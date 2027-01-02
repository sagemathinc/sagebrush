"""Sparse storage. Work with (row, column, value) triples between formats.
The public buffers themselves are authoritative, including unsorted indices,
explicit zeros and duplicates. A vector uses row zero internally.
"""
import numpy as np
import operator
import warnings
from bisect import bisect_left
from contextlib import nullcontext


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
        raise IndexError("shape mismatch: indexing arrays could not be broadcast together with shapes (%d,) (%d,)"
                         % (len(rows), len(cols)))
    return list(zip(rows, cols))


_dtypes = ("The only supported types are: bool, int8, uint8, int16, uint16, int32, uint32, int64, uint64, "
           "longlong, ulonglong, float32, float64, longdouble, complex64, complex128, clongdouble.")


def _supported(dtype):
    if dtype.kind not in "biufc" or dtype.name == "float16":
        raise ValueError("scipy.sparse does not support dtype %s. %s" % (dtype, _dtypes))


def _idx(shape, large=False):
    return np.int64 if large or max(shape) > 2147483647 else np.int32


def _workspace(what, need):
    # Array buffers have NumPy's own admission checks. Check Python lists
    # made from a shape (rather than the input buffers) before building them.
    if need < 2**16:
        # (asking costs more than a small operation)
        return
    from _capacity import capacity, effective_guard_bytes
    from _memguard import memory_guard
    record = capacity()
    room = effective_guard_bytes(record)
    if room is not None and need > room:
        raise memory_guard(what, need, room, "sparse workspace", record=record)


def _new(fmt, matrix, shape, dtype, entries, index=None, canonical=False, raw=False):
    cls = globals().get(fmt + ("_matrix" if matrix else "_array"))
    if fmt == "bsr":
        _unsupported("general BSR construction")
    if cls is None:
        raise ValueError("Format %s is unknown." % fmt)
    obj = object.__new__(cls)
    obj._setup(shape, dtype, index)
    obj._store(list(entries), canonical, raw)
    return obj


class matrix:
    """2-D result of a legacy sparse matrix reduction or dense conversion."""
    def __init__(self, a):
        if a.ndim > 2:
            shape = tuple(n for n in a.shape if n > 1)
            if len(shape) > 2:
                raise ValueError("shape too large to be a matrix.")
            a = a.reshape((1,) * (2 - len(shape)) + shape)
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

    def astype(self, dtype, copy=True):
        return matrix(self.A.astype(dtype, copy=copy))

    def __getattr__(self, name):
        if name in ("tolist", "shape", "dtype", "ndim", "size", "item"):
            return getattr(self.A, name)
        raise AttributeError(f"'matrix' object has no attribute '{name}'")


def _scalarlike(x):
    """SciPy's isscalarlike: a scalar or an array without dimensions."""
    if isinstance(x, np.ndarray):
        return x.ndim == 0
    return not isinstance(x, _Sparse) and np.isscalar(x)


def _operand(x):
    """An operand as an array, a scalar or a sparse array. NotImplemented leaves an unknown object to its own method."""
    if isinstance(x, matrix):
        return x.A
    if isinstance(x, np.ndarray) and not x.ndim:
        return x[()]
    if issparse(x) or isinstance(x, np.ndarray) or np.isscalar(x):
        return x
    a = np.asanyarray(x)
    if a.ndim == 0 and a.dtype.kind == "O" or hasattr(x, "shape"):
        return NotImplemented
    return a


_comparisons = {operator.eq: ("==", operator.ne), operator.ne: ("!=", operator.eq),
                operator.lt: ("<", operator.ge), operator.ge: (">=", operator.lt),
                operator.gt: (">", operator.le), operator.le: ("<=", operator.gt)}


def _ordering(op):
    if op not in (operator.lt, operator.le, operator.gt, operator.ge):
        return op

    def compare(x, y):
        # Complex numbers compare by their real parts, then by their imaginary parts.
        if not (np.iscomplexobj(x) or np.iscomplexobj(y)):
            return op(x, y)
        return np.where(x.real == y.real, op(x.imag, y.imag), op(x.real, y.real))
    return compare


def _failing(op):
    """Where the comparison is false. (SciPy takes the opposite one, which nan fails too)"""
    compare = _ordering(op)
    return lambda x, y: np.logical_not(compare(x, y))


_less = _ordering(operator.lt)


def _quotient(x, y):
    # A complex division by zero is nan in both parts, as in SciPy's kernel.
    z = np.divide(x, y)
    if z.dtype.kind == "c":
        z[y == 0] = complex(np.nan, np.nan)
    return z


def _larger(x, y):
    return np.where(_less(x, y), y, x)


def _smaller(x, y):
    return np.where(_less(y, x), y, x)


def _stretched(a, shape):
    return a if a.shape == shape else np.broadcast_to(a, shape)


def _width(dtype):
    return np.dtype(dtype).itemsize


def _cells(data):
    """The values as a list whose sums and products are the dtype's, up to the wrap _gather applies to integers."""
    return data.tolist() if data.dtype.kind in "biu" or data.dtype == np.float64 else list(data)


def _gather(values, dtype):
    """An array of a list computed from _cells. Integers wrap."""
    if dtype.kind not in "iu":
        return np.array(values, dtype=dtype)
    wide = dtype if dtype.itemsize == 8 else np.dtype(np.int64)
    try:
        return np.array(values, dtype=wide).astype(dtype)
    except OverflowError:
        low = -2**63 if wide.kind == "i" else 0
        return np.array([(v - low) % 2**64 + low for v in values], dtype=wide).astype(dtype)


def _totals(index, values, size):
    """The sums of an array of values by index (a list), added in order in their own dtype."""
    out = [0] * size
    # (Python's complex sum, unlike its product, is NumPy's)
    for i, v in zip(index, values.tolist() if values.dtype == np.complex128 else _cells(values)):
        out[i] += v
    return _gather(out, values.dtype)


def _merge(p, i, q, j):
    """Walk the rows of two canonical patterns (lists of pointers and indices) together. Return for each entry of
    their union its position in either one, or that one's length, then its index and the row pointers.
    """
    left, right, minor, ptr = [], [], [], [0]
    for r in range(len(p) - 1):
        s, e, t, f = p[r], p[r + 1], q[r], q[r + 1]
        while s < e and t < f:
            x, y = i[s], j[t]
            minor.append(x if x < y else y)
            left.append(s if x <= y else len(i))
            right.append(t if y <= x else len(j))
            if x <= y:
                s += 1
            if y <= x:
                t += 1
        while s < e:
            left.append(s)
            right.append(len(j))
            minor.append(i[s])
            s += 1
        while t < f:
            left.append(len(i))
            right.append(t)
            minor.append(j[t])
            t += 1
        ptr.append(len(minor))
    return left, right, minor, ptr


def _union(a, b, x, y):
    """The same for any two patterns, adding repeated entries of the values x and y. A row lists its indices in the
    reverse order of the first visit.
    """
    sides, minor, ptr, slots = [], [], [0], []
    p, i, q, j = a.indptr.tolist(), a.indices.tolist(), b.indptr.tolist(), b.indices.tolist()
    places = [0] * len(i), [0] * len(j)
    for r in range(len(p) - 1):
        first, seen = len(minor), {}
        for start, stop, indices, place in ((p[r], p[r + 1], i, places[0]), (q[r], q[r + 1], j, places[1])):
            for t in range(start, stop):
                k = indices[t]
                slot = seen.get(k)
                if slot is None:
                    slot = seen[k] = len(minor)
                    minor.append(k)
                place[t] = slot
        slots.extend(range(len(minor) - 1, first - 1, -1))
        ptr.append(len(minor))
    for place, values in zip(places, (x, y)):
        if values.ndim > 1:
            total = np.zeros((len(minor),) + values.shape[1:], dtype=values.dtype)
            for t, slot in enumerate(place):
                total[slot] += values[t]
        else:
            total = _totals(place, values, len(minor))
        sides.append(total[np.array(slots, dtype=np.int64)])
    return sides[0], sides[1], [minor[slot] for slot in slots], ptr


def _pointers(major, size):
    """Row pointers for the row of each entry."""
    if len(major) + size < 2000:
        counts = [0] * size
        for i in major.tolist():
            counts[i] += 1
        total, out = 0, [0]
        for n in counts:
            total += n
            out.append(total)
        return np.array(out, dtype=np.int64)
    return np.concatenate([np.zeros(1, dtype=np.int64), np.bincount(major, minlength=size)]).cumsum()


def _compact(ptr, keep):
    """Row pointers after dropping the entries where keep is false."""
    if len(keep) < 1000:
        total, before = 0, [0]
        for flag in keep.tolist():
            total += flag
            before.append(total)
        return np.array([before[p] for p in ptr.tolist()], dtype=np.int64)
    return np.concatenate([np.zeros(1, dtype=np.int64), np.cumsum(keep)])[ptr]


def _pack(like, shape, data, indices, indptr, index):
    """A compressed array of like's class from its three arrays."""
    result = object.__new__(type(like))
    result._setup(shape, data.dtype, index)
    result.data = data
    result.indices, result.indptr = indices.astype(result._index), indptr.astype(result._index)
    if like.format == "bsr":
        result.blocksize = data.shape[1:]
    return result


def _coordinates(is_matrix, shape, data, row, col, index):
    result = object.__new__(coo_matrix if is_matrix else coo_array)
    result._setup(shape, data.dtype, index)
    result.data, result._canonical = data, False
    result.row, result.col = row.astype(result._index), col.astype(result._index)
    return result


def _diagonal(a, is_matrix):
    """The square CSR array with a row or column on its diagonal, including the zeros."""
    data = a.toarray().ravel()
    n = len(data)
    like = object.__new__(csr_matrix if is_matrix else csr_array)
    return _pack(like, (n, n), data, np.arange(n), np.arange(n + 1), a._index)


def _to_blocks(a, blocksize):
    """a in BSR format with the given block size."""
    if a.format == "bsr" and a.blocksize == blocksize:
        return a
    r, c = blocksize
    m, n = a.shape
    if m % r or n % c:
        raise ValueError("invalid blocksize %s" % (blocksize,))
    a = a.tocsr()
    rows, cols = a._coordinate_lists()
    # Blocks of a row come in the order of their first entry.
    places, seen, minor, ptr, current = [], {}, [], [0], 0
    for i, j in zip(rows, cols):
        if i // r != current:
            ptr.extend([len(minor)] * (i // r - current))
            current, seen = i // r, {}
        slot = seen.get(j // c)
        if slot is None:
            slot = seen[j // c] = len(minor)
            minor.append(j // c)
        places.append((slot * r + i % r) * c + j % c)
    ptr.extend([len(minor)] * (m // r - current))
    blocks = _totals(places, a.data, len(minor) * r * c).reshape((len(minor), r, c))
    like = object.__new__(bsr_matrix if a._matrix else bsr_array)
    return _pack(like, a.shape, blocks, np.array(minor, dtype=np.int64), np.array(ptr, dtype=np.int64), a._index)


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
        if half or self._dtype.kind not in "biufc" or self._dtype.kind == "f" and self._dtype.itemsize == 2:
            raise ValueError("scipy.sparse does not support dtype %s. %s" % ("float16" if half else self.dtype, _dtypes))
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
            elif self.format == "dok":
                self._dict = dict(arg1.asformat("dok", copy=True).astype(self.dtype)._dict)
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
            if canonical and not raw and not col:
                # (no coordinate occurs twice, so the values are never compared)
                entries = sorted(entries)
            elif not raw:
                entries = _ordered(entries, col)
            self.data = np.array([v for i, j, v in entries], dtype=self.dtype)
            self.indices = np.array([i if col else j for i, j, v in entries], dtype=self._index)
            majors = np.array([j if col else i for i, j, v in entries], dtype=np.int64)
            self.indptr = _pointers(majors, self._major()).astype(self._index)
        elif fmt == "dok":
            index, kind = self._index, self.dtype.type
            self._dict = {(index(i), index(j)): kind(v) for i, j, v in entries}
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
        """(row, column, value) in storage order. (An iterator: a small array would pay more for a generator's end)"""
        if self.format in ("coo", "csr", "csc"):
            rows, cols = self._coordinate_lists()
            return zip(rows, cols, self.data)
        if self.format == "dok":
            return iter([(int(i), int(j), v) for (i, j), v in self._dict.items()])
        entries = []
        if self.format == "lil":
            kind = self.dtype.type
            for i, row in enumerate(self.rows):
                for j, v in zip(row, self.data[i]):
                    entries.append((i, j, kind(v)))
            return iter(entries)
        for k, row in zip(self.offsets.tolist(), self.data):
            for j, v in enumerate(row):
                i = j - k
                if v != 0 and 0 <= i < self.shape[0] and j < self.shape[1]:
                    entries.append((i, j, v))
        return iter(_ordered(entries))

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
        if self.shape != (1, 1):
            raise ValueError("The truth value of an array with more than one element is ambiguous. Use a.any() or a.all().")
        return self.nnz != 0

    def __iter__(self):
        if self.format == "csc":
            yield from self.tocsr()
            return
        if self.format == "csr" and self.ndim == 2:
            shape = (1, self.shape[1]) if self._matrix else self.shape[1:]
            for start, stop in zip(self.indptr.tolist(), self.indptr[1:].tolist()):
                yield _pack(self, shape, self.data[start:stop].copy(), self.indices[start:stop],
                            np.array([0, stop - start]), self._index)
            return
        for i in range(self.shape[0]):
            yield self[i]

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
        if self.format == "coo" and format == "csr" and self._canonical and len(self.data) < 1000:
            pairs = list(zip(*self._coordinate_lists()))
            if all([a < b for a, b in zip(pairs, pairs[1:])]):
                # Already in the rows' order: only the row pointers are new.
                result = object.__new__(csr_matrix if self._matrix else csr_array)
                result._setup(self.shape, self.dtype, self._index)
                result.data, result.indices = self.data.copy(), self.col.astype(result._index)
                result.indptr = _pointers(self.row, result._major()).astype(result._index)
                return result
        if self.format in ("csr", "csc", "bsr") and format == "dok":
            a = self.tocoo(copy=True)
            a.sum_duplicates()
            return a.asformat("dok")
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
        result = object.__new__(type(self))
        result._setup(self.shape, self.dtype, self._index)
        if self.format == "dok":
            result._dict = dict(self._dict)
            return result
        result.data = self.data.copy()
        if self.format == "coo":
            result.row, result.col, result._canonical = self.row.copy(), self.col.copy(), False
        else:
            result.indices, result.indptr = self.indices.copy(), self.indptr.copy()
        return result

    def astype(self, dtype, casting="unsafe", copy=True):
        if isinstance(dtype, str) and dtype in ("float16", "f2", "e"):
            if self.format == "dia":
                raise ValueError("Output dtype not compatible with inputs.")
            raise ValueError("scipy.sparse does not support dtype float16. " + _dtypes)
        dtype = np.dtype(dtype)
        if self.dtype == dtype:
            return self.copy() if copy else self
        if self.format not in ("dok", "coo", "csr", "csc", "dia", "bsr"):
            _supported(dtype)
        if self.format == "dia" and dtype.kind not in "biufc":
            raise ValueError("unsupported data types in input")
        if self.format != "dok" and not np.can_cast(self.dtype, dtype, casting=casting):
            raise TypeError("Cannot cast array data from %r to %r according to the rule '%s'"
                            % (self.dtype, dtype, casting))
        _supported(dtype)
        if self.format in ("coo", "csr", "csc", "dia", "bsr"):
            result = self.copy()
            result.data = self.data.astype(dtype)
            return result._dedupe()
        if self.format == "dok" and dtype.kind == "i" and self.dtype.kind != "c":
            # NumPy converts the list of values one by one, and refuses one that doesn't fit.
            info = np.iinfo(dtype)
            for v in self._dict.values():
                n = int(v)
                if not -2**63 <= n < 2**63:
                    raise OverflowError("Python int too large to convert to C long")
                if not info.min <= n <= info.max:
                    raise OverflowError("Python integer %d out of bounds for %s" % (n, dtype))
        rows, cols, data = self._triples()
        return _new(self.format, self._matrix, self.shape, dtype,
                    zip(rows.tolist(), cols.tolist(), data.astype(dtype)), self._index)

    @property
    def T(self):
        return self.transpose()

    def transpose(self, axes=None, copy=False):
        if axes is not None and self.format == "coo" and not self._matrix:
            if not hasattr(axes, "__len__") or len(axes) != self.ndim:
                raise ValueError("axes don't match matrix dimensions")
            if len(set(axes)) != self.ndim:
                raise ValueError("repeated axis in transpose")
            shape = tuple(self.shape[k] for k in axes)
            if self.ndim == 1:
                return self.copy() if copy else self._with_data(self.data)
            other = self.copy() if copy else self
            result = self._with_data(other.data)
            result.shape, result._canonical = shape, False
            result.row, result.col = ((other.row, other.col)[k] for k in axes)
            return result
        if self.ndim == 1 and (axes is None or self.format == "dok"):
            return self.copy() if copy or self.format == "dok" else self
        if axes is not None and (not hasattr(axes, "__len__") or tuple(axes) != (1, 0)):
            raise ValueError("Sparse %s do not support an 'axes' parameter because swapping dimensions is the only logical permutation."
                             % ("matrices" if self.format == "coo" else "arrays/matrices"))
        if self.ndim == 1:
            return self.copy() if copy else self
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
                if not hasattr(k, "__index__"):
                    if not isinstance(k, str) and int(k) == k:
                        raise ValueError("Inexact indices into sparse matrices are not allowed")
                    raise IndexError("Index dimension must be 1 or 2. Got 0")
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
                    if not axes and not assigning:
                        raise ValueError("row index %d out of bounds" % bad)
                    raise IndexError("%s index (%d) out of bounds" % ("column" if axes else "row", bad))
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
        if self.format in ("csr", "csc") and len(shape) == self.ndim:
            # Slices keep each row's (or column's) storage order, and repeated entries.
            major = 1 if self.format == "csc" else 0
            if (self.format == "csr" and isinstance(key, tuple) and len(key) == 2 and np.isscalar(key[0]) and isinstance(cols, range)
                    and cols.step < 0):
                # One row read backwards is stored in its new order.
                entries.reverse()
            return _new(self.format, self._matrix, shape, self.dtype, sorted(entries, key=lambda e: e[major]),
                        self._index, raw=True)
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
        if isinstance(value, np.generic) and self.format != "coo":
            # (cast as an array is: an integer wraps)
            value = value.astype(self.dtype)
        if self.format == "lil":
            if (issparse(value) and len(key) == 2 and all(isinstance(k, slice) and k == slice(None) for k in key)
                    and value.shape == self.shape):
                other = type(self)(value, dtype=self.dtype)
                self.rows, self.data = other.rows, other.data
                return
            if single:
                if issparse(value):
                    value = value.toarray()
                if isinstance(value, (list, tuple)):
                    value = np.asarray(value, dtype=self.dtype)
                    if value.size != 1:
                        raise ValueError("Trying to assign a sequence to an item")
                if isinstance(value, np.ndarray):
                    if value.size != 1:
                        raise ValueError("can only convert an array of size 1 to a Python scalar")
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
                    if contains(i, j) and (i, j) not in updates:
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
        m, n = self.shape
        if k >= n and k > 0 or -k >= m and k < 0:
            raise ValueError("k exceeds array dimensions")
        values = np.asarray(values)
        size = min(m + min(k, 0), n - max(k, 0))
        if values.ndim:
            if not len(values) and self.format != "dia":
                return
            size = min(size, len(values))
            values = values[:size]
        rows, cols = np.arange(size) + max(0, -k), np.arange(size) + max(0, k)
        _workspace("Sparse diagonal entries", 96 * size)
        if self.format in ("lil", "dok"):
            for i, j, v in zip(rows.tolist(), cols.tolist(), values if values.ndim else [values] * size):
                self[i, j] = v
        elif self.format == "dia":
            self._set_dia(values, k, size)
        elif self.format == "bsr":
            _unsupported("BSR setdiag")
        elif self.format == "coo":
            self._replace_diagonal(values, k, size, rows, cols)
        elif size > 0 and m and n:
            x = np.broadcast_to(np.asarray(values, dtype=self.dtype), (size,)) if values.ndim < 2 else values
            if values.ndim > 1:
                x = np.broadcast_to(values.astype(self.dtype).squeeze(), (size,))
            i, j, _ = self._triples()
            wanted = (j.astype(np.int64) - i == k) & (i < rows[0] + size)
            if np.count_nonzero(wanted) > len(np.unique(i[wanted])):
                self.sum_duplicates()
                i, j, _ = self._triples()
                wanted = (j.astype(np.int64) - i == k) & (i < rows[0] + size)
            if np.count_nonzero(wanted) == size:
                self.data[wanted] = x[i[wanted] - rows[0]]
                return
            # A value list promotes the dtype here, as SciPy's detour through COO does.
            ordered = self.has_sorted_indices
            a = self.tocoo(copy=True)
            a._replace_diagonal(values, k, size, rows, cols)
            major, minor = (a.col, a.row) if self.format == "csc" else (a.row, a.col)
            order = np.lexsort((minor, major)) if ordered else np.argsort(major, kind="stable")
            self.data, self.indices = a.data[order], minor[order].astype(self._index)
            counts = np.bincount(major, minlength=self._major())
            self.indptr = np.concatenate([[0], np.cumsum(counts)]).astype(self._index)

    def _replace_diagonal(self, values, k, size, rows, cols):
        keep = (self.col.astype(np.int64) - self.row != k) | (self.row >= max(0, -k) + size)
        if not values.ndim:
            values = np.full(size, values, dtype=self.dtype)
        data = np.concatenate((self.data[keep], values))
        self.row = np.concatenate((self.row[keep], rows)).astype(self._index)
        self.col = np.concatenate((self.col[keep], cols)).astype(self._index)
        self.data, self._canonical = data, False

    def _set_dia(self, values, k, size):
        start = max(0, k)
        count, width = self.data.shape
        known = self.offsets == k
        data = np.zeros((count + (not known.any()), max(start + size, width)), dtype=self.dtype)
        data[:count, :width] = self.data
        if not known.any():
            self.offsets = np.append(self.offsets, self.offsets.dtype.type(k))
        data[self.offsets == k, start:start + size] = values
        self.data = data

    def resize(self, *shape):
        if len(shape) == 1 and not np.isscalar(shape[0]):
            shape = shape[0]
        shape = tuple(operator.index(n) for n in shape)
        ranks = (1, 2) if self.format in ("csr", "coo", "dok") and not self._matrix else (2,)
        if len(shape) not in ranks:
            raise ValueError("shape must have length in %s. Got new_shape=%s" % (ranks, shape))
        shape = _shape(shape)
        if self.format == "dia":
            self.data = self.data[:, :shape[1]].copy()
            if shape[0] > self.shape[0]:
                # Clear what the old shape hid.
                self.data[self.offsets[:, None] + self.shape[0] <= np.arange(self.data.shape[1])] = 0
            self.shape = shape
            return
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
        result = _new("lil" if self.format == "lil" else "coo", self._matrix, shape, self.dtype, entries, self._index,
                      raw=self.format == "lil")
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

    def _reduce_result(self, a, axis, out, within=False):
        if self._matrix and axis is not None:
            a = a.reshape((1, -1) if axis == 0 else (-1, 1))
        if out is not None:
            return self._reduce_into(a, (), None, out) if within else self._deliver(a, out)
        return matrix(a) if self._matrix and axis is not None else a

    def count_nonzero(self, axis=None):
        if self.format == "dia" and axis is not None:
            raise NotImplementedError("count_nonzero over an axis is not implemented for DIA format")
        if axis is None:
            if isinstance(self, _Numeric):
                return np.int64(np.count_nonzero(self._dedupe().data))
            if self.format == "dia":
                return np.int64(sum(1 for i, j, v in self._entries()))
            count = sum(1 for i, j, v in self._entries() if v != 0)
            return np.int64(count) if self.nnz or self.format == "lil" and self.shape[0] else count
        if self.format in ("dok", "bsr"):
            return (self.tocoo() if self.format == "dok" else self.tocsr()).count_nonzero(axis=axis)
        return self._counts(axis, True)

    def _counts(self, axis, nonzero):
        """Stored (or nonzero) entries along an axis."""
        if nonzero:
            self._dedupe()
        if axis < 0:
            axis += self.ndim
        if not 0 <= axis < self.ndim:
            raise ValueError("axis out of bounds")
        if self.ndim == 1 and self.format == "csr":
            return np.count_nonzero(self.data) if nonzero else self.nnz
        size = self.shape[1 - axis]
        rows, cols, data = self._triples()
        index = rows if axis else cols
        if nonzero:
            index = index[data != 0]
        counts = np.bincount(index, minlength=size)
        major = (self.format == "csr" and axis == 1) or (self.format == "csc" and axis == 0)
        return counts.astype(self._index) if major and (not nonzero or data.all()) else counts

    def _within(self, axis):
        """Whether SciPy sums along this axis row by row (or column by column), and ends in NumPy's own reduction."""
        return self.format == "dia" or self.ndim == 2 and (self.format == "csr" and axis in (1, -1)
                                                          or self.format == "csc" and axis in (0, -2))

    def sum(self, axis=None, dtype=None, out=None):
        within = self._within(axis)
        axis = self._axis(axis)
        kind = self.dtype.kind
        wide = np.dtype(np.int64 if kind in "bi" else np.uint64) if kind in "biu" else self.dtype
        if dtype is not None:
            dtype = np.dtype(dtype)
            if not within:
                # Repeated entries are added in the storage dtype, then cast, then summed in the wider one.
                total = self._dedupe().astype(dtype, copy=False).sum(axis=axis, out=out)
                return total if total.dtype == dtype else total.astype(dtype)
            wide = dtype
        if axis is None and self.format != "dia":
            if not self.nnz:
                values = np.zeros(1, dtype=self.dtype)
            elif self.format == "dok":
                values = np.array(list(self._dict.values()), dtype=self.dtype)
            elif self.format == "lil":
                values = np.array([v for row in self.data for v in row], dtype=self.dtype)
            else:
                # Coalesce in the storage dtype before promoting the sum.
                values = self._dedupe().data
            return self._reduce_all(values, None, out)
        along = 1 if axis is None else axis
        if self.format in ("coo", "csr", "csc"):
            index, data = self._coordinate_lists()[1 - along], self.data
        else:
            entries = list(self._entries())
            index = [e[1 - along] for e in entries]
            data = np.array([e[2] for e in entries], dtype=self.dtype)
        values = _totals(index, data.astype(wide), self.shape[1 - along])
        return self._reduce_all(values, dtype, out) if axis is None else self._reduce_result(values, axis, out, within)

    def _reduce_all(self, values, dtype, out):
        """The sum of all the values."""
        if out is None:
            return values.sum(dtype=dtype)
        values = values.reshape((1, -1)) if self._matrix else values.ravel()
        return self._reduce_into(values, None, dtype, out)

    def _reduce_into(self, values, axis, dtype, out):
        # NumPy's reduction checks and casts for out. SciPy's legacy matrices go on with it as numpy.matrix's sum does: a matrix is
        # given back, its element where all is summed, and an array fails.
        dense = _is_matrix(out)
        values.sum(axis=axis, dtype=dtype, out=out.A if dense else out, keepdims=self._matrix)
        if self._matrix and dense:
            return out[0, 0] if axis is None else out
        if self._matrix:
            raise AttributeError("%r object has no attribute '_collapse'" % "numpy.ndarray")
        return out

    def mean(self, axis=None, dtype=None, out=None):
        axis = self._axis(axis)
        n = self.shape[axis] if axis is not None else self.shape[-1] * (self.shape[0] if self.ndim == 2 else 1)
        own = np.dtype(float) if self.dtype.kind in "biu" else self.dtype
        if self.dtype.kind in "biu" and n:
            # The sum of integers is exact, so one division rounds correctly. SciPy scales every element by 1/n first.
            rows, cols, data = self._triples()
            if axis is None:
                result = self._reduce_all(np.array([sum(data.tolist()) / n]), None, out)
            else:
                totals = [0] * self.shape[1 - axis]
                for k, v in zip((cols if axis == 0 else rows).tolist(), data.tolist()):
                    totals[k] += v
                values = np.array([v / n for v in totals], dtype=float)
                result = self._reduce_result(values, axis, out, self.format == "dia")
        else:
            wide = own
            if dtype is not None and np.dtype(dtype).kind in "fc":
                # SciPy rounds to the array's own precision before a wider dtype.
                wide = np.result_type(own, dtype)
            result = self.astype(wide, copy=False)._scale(1.0 / n).sum(axis=None if axis is None else (axis,), out=out)
        if out is not None:
            return result if self.format == "dia" or result.dtype == own else result.astype(own)
        return result if dtype is None else result.astype(dtype)

    def _deliver(self, values, out):
        if out.shape != values.shape:
            raise ValueError("out dimensions do not match shape")
        out[...] = values
        return out

    def _scale(self, factor):
        factor = _operand(factor)
        if self.format in ("coo", "csr", "csc", "dia", "bsr"):
            return self._with_data(self.data * factor)
        dtype = (np.zeros(1, dtype=self.dtype) * factor).dtype
        if self.format == "lil":
            if factor == 0:
                return type(self)(self.shape, dtype=self.dtype)
            result = self.astype(dtype)
            for i, row in enumerate(result.data):
                result.data[i] = [v * factor for v in row]
            return result
        result = type(self)(self.shape, dtype=dtype)
        result._dict = {k: v * factor for k, v in self._dict.items()}
        return result

    def _with_data(self, data):
        # The same stored coordinates with other values.
        result = self.copy()
        result.data = data
        return result

    def _unary(self, op):
        if self.format not in ("csr", "csc", "coo", "dia", "bsr"):
            return self.tocsr()._unary(op)
        return self._with_data(op(self.data))

    def _dedupe(self):
        if isinstance(self, _Numeric):
            self.sum_duplicates()
        return self

    def __neg__(self):
        if self.dtype.kind == "b":
            raise NotImplementedError("Negating a sparse boolean matrix is not supported." if self.format == "dok"
                                      else "negating a boolean sparse array is not supported")
        if self.format == "dok":
            result = type(self)(self.shape, dtype=self.dtype)
            result._dict = {k: -v for k, v in self._dict.items()}
            return result
        return self._unary(operator.neg)

    def __abs__(self):
        return self._dedupe()._unary(abs)

    def __round__(self, ndigits=0):
        if self.dtype.kind == "b":
            raise ValueError("scipy.sparse does not support dtype float16. " + _dtypes)
        if self.dtype.kind == "c":
            return self._dedupe()._unary(lambda data: (np.around(data.real, decimals=ndigits)
                                                      + 1j * np.around(data.imag, decimals=ndigits)).astype(data.dtype))
        return self._dedupe()._unary(lambda data: np.around(data, decimals=ndigits))

    def conjugate(self, copy=True):
        if self.dtype.kind == "c":
            return self._unary(np.conjugate)
        return self.copy() if copy else self

    def conj(self, copy=True):
        return self.conjugate(copy=copy)

    @property
    def real(self):
        return self._unary(lambda data: data.real)

    @property
    def imag(self):
        return self._unary(lambda data: data.imag)

    def nonzero(self):
        a = self if self.format == "csr" else self.tocsr() if self.format == "csc" else self.tocoo()
        rows, cols, data = a._triples()
        mask = data != 0
        return (rows[mask], cols[mask]) if self.ndim == 2 else (cols[mask],)

    def trace(self, offset=0):
        return self.diagonal(k=offset).sum()

    def _divide(self, other):
        other = _operand(other)
        if other is NotImplemented:
            return other
        if _scalarlike(other):
            if self.format in ("lil", "dok"):
                return self._cell_quotient(other)
            if self.dtype.kind == "c":
                return self._scale(1 / other)
            return self.astype(float, copy=False)._scale(1 / other)
        if not issparse(other):
            return self.multiply(np.divide(1, other))
        a = self.tocsr()
        real = a.dtype.kind != "c"
        if real:
            a = a.astype(float, copy=False)
        if a.shape != other.shape:
            raise ValueError("inconsistent shapes %s and %s" % (a.shape, other.shape))
        # The quotient of two implicit zeros is nan, so the result is dense. SciPy keeps a real dividend's dtype
        # and so drops the imaginary part of a complex quotient. Here the result is complex, as with dense arrays.
        with np.errstate(all="ignore"):
            quotient = a._binopt(other, _quotient).tocoo()
            out = np.full(self.shape, np.nan, dtype=quotient.dtype if real else a.dtype)
            out[other.nonzero()] = 0
            out[quotient.coords] = quotient.data.astype(out.dtype, copy=False)
        return matrix(out) if self._matrix else out

    def _cell_quotient(self, other):
        """LIL or DOK divided by a scalar."""
        integral = self.dtype.kind in "biu"
        # SciPy keeps an integer dtype, and so truncates the quotients on conversion. This is CSR's dtype.
        dtype = (np.zeros(1, dtype=float if integral else self.dtype) * other).dtype

        # (in double precision, but a Python zero still raises for LIL's Python numbers)
        double = np.float64 if integral and (self.format == "dok" or isinstance(other, np.generic)) else None
        result = self.copy()
        result._dtype = dtype
        if self.format == "dok":
            result._dict = {k: (double(v) if double else v) / other for k, v in self._dict.items()}
        else:
            for i, row in enumerate(self.data):
                result.data[i] = [(double(v) if double else v) / other for v in row]
        return result

    def __truediv__(self, other):
        return self._divide(other)

    def __rtruediv__(self, other):
        return NotImplemented

    def _inplace(self, other, divide):
        if not _scalarlike(other):
            return NotImplemented
        if isinstance(other, np.ndarray):
            other = other[()]
        if self.format in ("lil", "dok"):
            quotient = self / other if divide else None
            if self.dtype.kind in "biu" and (divide or np.asarray(other).dtype.kind in "fc"):
                # Let NumPy raise its casting error, where SciPy truncates.
                one = np.ones(1, dtype=self.dtype)
                with np.errstate(all="ignore"):
                    (np.divide if divide else np.multiply)(one, other, out=one)
            if self.format == "lil":
                self[:, :] = quotient if divide else self * other
            elif divide:
                self._dict.update(quotient._dict)
            else:
                for key, v in self._dict.items():
                    self._dict[key] = v * other
        else:
            np.multiply(self.data, 1. / other if divide else other, out=self.data)
        return self

    def __imul__(self, other):
        return self._inplace(other, False)

    def __itruediv__(self, other):
        return self._inplace(other, True)

    def power(self, n, dtype=None):
        """Raise every stored element to the nonzero scalar power n."""
        if self.format in ("lil", "dok"):
            return self.tocsr().power(n, dtype=dtype)
        if not _scalarlike(n):
            raise NotImplementedError("input is not scalar")
        n = _operand(n)
        if not n:
            raise NotImplementedError("zero power is not supported as it would densify the matrix.\n"
                                      "Use `np.ones(A.shape, dtype=A.dtype)` for this case.")
        data = self._dedupe().data
        if dtype is not None:
            data = data.astype(dtype, copy=False)
        if data.dtype.kind == "b" and type(n) is int and n == 2:
            # NumPy dispatches ** 2 to square, whose first loop is int8.
            data = data.astype(np.int8)
        return self._with_data(data ** n)

    def __pow__(self, exponent):
        if self._matrix:
            if self.shape[0] != self.shape[1]:
                raise TypeError("sparse matrix is not square")
            if isinstance(exponent, np.bool_) or not isinstance(exponent, (int, np.integer)):
                if np.ndim(exponent) == 0:
                    try:
                        loose = bool(int(exponent) == exponent)
                    except (TypeError, ValueError):
                        loose = False
                    if loose and isinstance(exponent, np.ndarray) and exponent.dtype.kind in "iu":
                        return self ** int(exponent)
                    if loose:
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
        return self.power(exponent)

    def _coordinate_lists(self):
        """Row and column lists in storage order. A vector is row zero."""
        if self.format == "coo":
            return self.row.tolist(), self.col.tolist()
        if self.format not in ("csr", "csc"):
            rows, cols, _ = self._triples()
            return rows.tolist(), cols.tolist()
        major, start = [], 0
        for i, stop in enumerate(self.indptr[1:].tolist()):
            if stop > start:
                major.extend([i] * (stop - start))
                start = stop
        minor = self.indices.tolist()
        return (minor, major) if self.format == "csc" else (major, minor)

    def _triples(self):
        """Row, column and value arrays in storage order. A vector is row zero."""
        if self.format == "coo":
            return self.row, self.col, self.data
        if self.format in ("csr", "csc"):
            if len(self.indices) < 1000:
                major = np.array(self._coordinate_lists()[self.format == "csc"], dtype=self._index)
            else:
                major = np.repeat(np.arange(self._major()), np.diff(self.indptr)).astype(self._index)
            return (self.indices, major, self.data) if self.format == "csc" else (major, self.indices, self.data)
        entries = list(self._entries())
        return (np.array([e[0] for e in entries], dtype=self._index),
                np.array([e[1] for e in entries], dtype=self._index),
                np.array([e[2] for e in entries], dtype=self.dtype))

    def _like(self, other):
        """other in this compressed format (and this block size)."""
        if self.format == "bsr":
            return _to_blocks(other, self.blocksize)
        return other.asformat(self.format)

    def _binopt(self, other, op):
        """Combine two compressed arrays of one shape elementwise, dropping zeros as SciPy's csr_binop does.
        The rows stay sorted if both operands are canonical. Otherwise each lists its columns in the reverse
        order of the first visit.
        """
        b = self._like(other)
        dtype = np.result_type(self.dtype, b.dtype)
        x, y = self.data.astype(dtype, copy=False), b.data.astype(dtype, copy=False)
        if not (self.has_canonical_format and b.has_canonical_format):
            x, y, minor, ptr = _union(self, b, x, y)
        elif len(self.indices) == len(b.indices) and (self.indptr == b.indptr).all() and (self.indices == b.indices).all():
            minor, ptr = self.indices, self.indptr
        else:
            left, right, minor, ptr = _merge(self.indptr.tolist(), self.indices.tolist(),
                                             b.indptr.tolist(), b.indices.tolist())
            zero = np.zeros((1,) + x.shape[1:], dtype=dtype)
            x = np.concatenate([x, zero])[np.array(left, dtype=np.int64)]
            y = np.concatenate([y, zero])[np.array(right, dtype=np.int64)]
        data = op(x, y)
        minor, ptr = np.asarray(minor, dtype=np.int64), np.asarray(ptr, dtype=np.int64)
        keep = (data != 0).any(axis=(1, 2)) if data.ndim > 1 else data != 0
        if not keep.all():
            data, minor, ptr = data[keep], minor[keep], _compact(ptr, keep)
        return _pack(self, self.shape, data, minor, ptr, max(self._index, b._index, key=_width))

    def _scalar_binopt(self, other, op):
        self._dedupe()
        data = op(self.data, other)
        keep = data != 0
        if keep.all():
            return _pack(self, self.shape, data, self.indices, self.indptr, self._index)
        return _pack(self, self.shape, data[keep], self.indices[keep], _compact(self.indptr, keep), self._index)

    def _multiply_dense(self, other):
        # Only visit the sparse support, even for infinite multipliers.
        a = self if self.format in ("csr", "csc", "bsr") else self.tocsr()
        if other.ndim > 2:
            return np.multiply(a.toarray(), other)
        if other.size == 1:
            return a._scale(other.ravel()[0]).reshape(np.broadcast_shapes(self.shape, other.shape))
        if self.shape in ((1,), (1, 1)):
            return np.multiply(a.data.sum(), other).reshape(np.broadcast_shapes(self.shape, other.shape))
        ret = a.tocoo(copy=True)
        dense = np.atleast_2d(other)
        m, n = self.shape if self.ndim == 2 else (1, self.shape[0])
        p, q = dense.shape
        if self.shape == other.shape or p == 1 != m and q == n or q == 1 != n and p == m and self.ndim == 2:
            # (the zeros are arrays, which an empty dense factor accepts)
            zeros = np.zeros(ret.nnz, dtype=np.int64)
            ret.data = np.multiply(ret.data, dense[ret.row if p == m else zeros, ret.col if q == n else zeros])
            return ret
        if m == 1 and q in (1, n) or n == 1 != m and p in (1, m):
            # A sparse row or column repeats along the other axis.
            copies = p if m == 1 else q
            _workspace("Sparse product entries", 128 * copies * ret.nnz)
            if m == 1:
                data = np.multiply(ret.data, dense if q == 1 else dense[:, ret.col])
                row, col = np.repeat(np.arange(p), ret.nnz), np.tile(ret.col, p)
            else:
                data = np.multiply(ret.data[:, None], dense if p == 1 else dense[ret.row])
                row, col = np.repeat(ret.row, q), np.tile(np.arange(q), ret.nnz)
            return _coordinates(self._matrix, (p, n) if m == 1 else (m, q), data.ravel(), row, col, a._index)
        raise ValueError("inconsistent shapes %s and %s" % (self.shape, other.shape))

    def _multiply_sparse(self, other):
        # SciPy's cases, in its order: they decide the class and format of the result.
        if self.shape == other.shape:
            return self._binopt(other, operator.mul)
        if other.shape == (1, 1):
            result = self._scale(other.toarray()[0, 0])
            return result.reshape((1, self.shape[0])) if self.ndim == 1 else result
        if other.shape == (1,):
            return self._scale(other.toarray()[0])
        if self.shape in ((1,), (1, 1)):
            return other._scale(self.data.sum())
        m, n = self.shape if self.ndim == 2 else (1, self.shape[0])
        p, q = other.shape if other.ndim == 2 else (1, other.shape[0])
        if m == 1 and q == 1:
            return other._product(self.reshape((m, n)).tocsc())
        if n == 1 and p == 1:
            return self._product(other.reshape((p, q)).tocsc())
        if p == 1 and n == q:
            result = self._product(_diagonal(other, self._matrix))
            return result if self.ndim == 2 else result.reshape((1, q))
        if m == 1 and n == q:
            return other._product(_diagonal(self, self._matrix))
        if q == 1 and m == p:
            return _diagonal(other, self._matrix)._product(self)
        if n == 1 and m == p:
            return _diagonal(self, self._matrix)._product(other)
        raise ValueError("inconsistent shapes %s and %s" % (self.shape, other.shape))

    def multiply(self, other):
        """Multiply elementwise by a scalar, a dense array or a sparse one, broadcasting two dimensions."""
        if isinstance(other, matrix):
            other = other.A
        if _scalarlike(other):
            return self._scale(other)
        if self.format == "dia":
            if issparse(other):
                if other.format == "dia" and other.shape == self.shape:
                    return self._dia_binary(other, operator.mul)
            elif isinstance(other, np.ndarray) and other.ndim > 2:
                return self.toarray() * other
            elif isinstance(other, np.ndarray) and not ({0, 1} & set(self.shape) or 0 in other.shape):
                return self._dia_dense(np.atleast_2d(other))
        if issparse(other):
            a = self if self.format in ("csr", "csc", "bsr") else self.tocsr()
            return a._multiply_sparse(other)
        other = np.asanyarray(other)
        if other.size == 1 and other.dtype.kind == "O":
            return NotImplemented
        return self._multiply_dense(other)

    def _dia_dense(self, other):
        m, n = self.shape
        p, q = other.shape
        if p not in (1, m) or q not in (1, n):
            raise ValueError("inconsistent shapes")
        cols = np.arange(min(self.data.shape[1], n))
        data = self.data[:, :len(cols)].astype(np.result_type(self.dtype, other.dtype))
        if p == 1:
            # (a 1 x 1 factor broadcasts too)
            data = data * other[0, :len(cols)]
        else:
            data = data * other[(cols - self.offsets[:, None]) % m, 0 if q == 1 else cols]
        return type(self)((data, self.offsets.copy()), shape=self.shape)

    def _dia_binary(self, other, op):
        # Addition retains the union of offsets even for a cancellation.
        # Multiplication retains just the common offsets.
        left, right = self.offsets.tolist(), other.offsets.tolist()
        multiply = op is operator.mul
        dtype = np.result_type(self.dtype, other.dtype)
        if not multiply and left == right:
            data = op(self.data, other.data)
            return type(self)((data, self.offsets.copy()), shape=self.shape)
        offsets = sorted(set(left).intersection(right) if multiply else set(left).union(right))
        width = (min if multiply else max)(self.data.shape[1], other.data.shape[1])
        if not multiply and not (self.data.shape[1] == other.data.shape[1] and len(offsets) in (len(left), len(right))):
            width = min(self.shape[0] + offsets[-1], self.shape[1])
        data = np.zeros((len(offsets), width), dtype=dtype)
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
        if 0 in self.shape or 0 in other.shape:
            return type(self)((m, n))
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

    def _add_sparse(self, other):
        if self.format == "dia":
            return self._dia_binary(other, operator.add) if other.format == "dia" else other._add_sparse(self)
        a = self if self.format in ("csr", "csc", "bsr") else self.tocsr()
        return a._binopt(other, operator.add)

    def _add_dense(self, other):
        rows, cols, data = self._triples()
        out = np.array(other, dtype=np.result_type(self.dtype, other.dtype))
        if not isinstance(self, _Numeric) or self.has_canonical_format:
            out[(rows, cols) if self.ndim == 2 else cols] += data.astype(out.dtype, copy=False)
        else:
            # Each repeated entry is added in turn.
            for i, j, v in zip(rows.tolist(), cols.tolist(), data.astype(out.dtype)):
                out[(i, j) if self.ndim == 2 else j] += v
        return matrix(out) if self._matrix else out

    def __add__(self, other):
        if isinstance(other, matrix):
            other = other.A
        if _scalarlike(other):
            if other == 0:
                return self.copy()
            raise NotImplementedError("adding a nonzero scalar to a sparse array is not supported")
        if issparse(other):
            if other.shape != self.shape:
                raise ValueError("inconsistent shapes")
            return self._add_sparse(other)
        if not isinstance(other, np.ndarray):
            return NotImplemented
        # The dense operand may be broadcast, but never the sparse one.
        return self._add_dense(_stretched(other, self.shape))

    def __radd__(self, other):
        return self.__add__(other)

    def __sub__(self, other):
        if isinstance(other, matrix):
            other = other.A
        if _scalarlike(other):
            if other == 0:
                return self.copy()
            raise NotImplementedError("subtracting a nonzero scalar from a sparse array is not supported")
        if issparse(other):
            if other.shape != self.shape:
                raise ValueError("inconsistent shapes")
            if self.format == other.format == "dia":
                return self._dia_binary(other, operator.sub)
            a = self if self.format in ("csr", "csc", "bsr") else self.tocsr()
            both = a.dtype.kind == other.dtype.kind == "b"
            return a._binopt(other, operator.ne if both else operator.sub)
        if not isinstance(other, np.ndarray):
            return NotImplemented
        a = self.toarray() - _stretched(other, self.shape)
        return matrix(a) if self._matrix else a

    def __rsub__(self, other):
        if isinstance(other, matrix):
            other = other.A
        if _scalarlike(other):
            if other == 0:
                return -self
            raise NotImplementedError("subtracting a sparse array from a nonzero scalar is not supported")
        if not isinstance(other, np.ndarray):
            return NotImplemented
        a = _stretched(other, self.shape) - self.toarray()
        return matrix(a) if self._matrix else a

    def _complement(self):
        """True where this compressed boolean array has no entry."""
        rows, cols, _ = self._triples()
        major, minor = (cols, rows) if self.format == "csc" else (rows, cols)
        mask = np.ones((self._major(), self.shape[0 if self.format == "csc" else -1]), dtype=bool)
        mask[major, minor] = False
        major, minor = np.nonzero(mask)
        ptr = _pointers(major, len(mask))
        if not self.has_canonical_format:
            # SciPy's rows then run backwards.
            minor = minor[(ptr[:-1] + ptr[1:] - 1)[major] - np.arange(len(major))]
        return _pack(self, self.shape, np.ones(len(minor), dtype=bool), minor, ptr, self._index)

    def _small_comparison(self, other, op):
        """What _comparison returns for small real operands in canonical form, without building the complement."""
        size, other = self.shape[0 if self.format == "csc" else -1], self._like(other)
        dtype = np.result_type(self.dtype, other.dtype)
        if (self._major() * size > 1000 or dtype.kind == "c"
                or not (self.has_canonical_format and other.has_canonical_format)):
            return None
        rows, minor, ptr = [], [], [0]
        for a in self, other:
            lines, start, indices = [], 0, a.indices.tolist()
            values = a.data.astype(dtype, copy=False).tolist()
            for stop in a.indptr[1:].tolist():
                line = [0] * size
                for t in range(start, stop):
                    line[indices[t]] = values[t]
                lines.append(line)
                start = stop
            rows.append(lines)
        for x, y in zip(*rows):
            minor.extend([j for j in range(size) if op(x[j], y[j])])
            ptr.append(len(minor))
        index = max(self._index, other._index, key=_width)
        return _pack(self, self.shape, np.ones(len(minor), dtype=bool), np.array(minor, dtype=np.int64),
                     np.array(ptr, dtype=np.int64), index)

    def _comparison(self, other, op):
        dense = isinstance(other, matrix)
        other = _operand(other)
        if other is NotImplemented:
            return other
        symbol, negated = _comparisons[op]
        if issparse(other) and self.shape != other.shape:
            if op in (operator.eq, operator.ne):
                return op is operator.ne
            raise ValueError("inconsistent shape")
        a = self if self.format in ("csr", "csc") else self.tocsr() if _scalarlike(other) or issparse(other) else None
        if _scalarlike(other):
            if not (_ordering(op) if isinstance(other, np.generic) else op)(0, other):
                if np.isnan(other):
                    return type(self)(self.shape, dtype=bool)
                return a._scalar_binopt(other, _ordering(op))
            warnings.warn("Comparing a sparse matrix with %s using %s is inefficient. Try using %s instead."
                          % (other, symbol, _comparisons[negated][0]), SparseEfficiencyWarning, stacklevel=3)
            if np.isnan(other):
                return type(self)(np.ones(self.shape, dtype=bool))
            return a._scalar_binopt(other, _failing(op))._complement()
        if not issparse(other):
            result = op(self.toarray(), other)
            return matrix(result) if (self._matrix or dense) and isinstance(result, np.ndarray) else result
        if not op(0, 0):
            return a._binopt(other, _ordering(op))
        # A true comparison at implicit zeros fills the entire shape.
        warnings.warn("Comparing two sparse matrices using %s is inefficient. Try using %s instead."
                      % (symbol, _comparisons[negated][0]), SparseEfficiencyWarning, stacklevel=3)
        small = a._small_comparison(other, op)
        return small if small is not None else a._binopt(other, _failing(op))._complement()

    def __eq__(self, other):
        return self._comparison(other, operator.eq)

    def __ne__(self, other):
        return self._comparison(other, operator.ne)

    def __lt__(self, other):
        return self._comparison(other, operator.lt)

    def __le__(self, other):
        return self._comparison(other, operator.le)

    def __gt__(self, other):
        return self._comparison(other, operator.gt)

    def __ge__(self, other):
        return self._comparison(other, operator.ge)

    def _extremum(self, other, op):
        dense = isinstance(other, matrix)
        other = _operand(other)
        if other is NotImplemented:
            raise NotImplementedError("maximum or minimum with an unrecognized array type is not supported")
        a = self if self.format in ("csr", "csc") else self.tocsr()
        if _scalarlike(other):
            if op(0, other):
                warnings.warn("Taking %s with a %s number results in a dense matrix."
                              % (op.__name__, "positive" if op is np.maximum else "negative"),
                              SparseEfficiencyWarning, stacklevel=3)
                return type(self)(op(self.toarray(), other))
            return a._scalar_binopt(other, op)
        if not issparse(other):
            result = op(self.toarray(), other)
            return matrix(result) if self._matrix or dense else result
        if self.shape != other.shape:
            raise ValueError("inconsistent shapes self.shape=%s other.shape=%s" % (self.shape, other.shape))
        return a._binopt(other, _larger if op is np.maximum else _smaller)

    def maximum(self, other):
        return self._extremum(other, np.maximum)

    def minimum(self, other):
        return self._extremum(other, np.minimum)

    def __mul__(self, other):
        return self._matmul(other) if self._matrix else self.multiply(other)

    def __rmul__(self, other):
        return self._rmatmul(other) if self._matrix else self.multiply(other)

    def dot(self, other):
        # (COO alone also takes a 0-d array as a scalar here)
        scalar = np.isscalar(other) or self.format == "coo" and _scalarlike(other)
        return self * other if scalar else self @ other

    def _matmul(self, other):
        """The matrix product, or a scalar multiple (legacy matrices' * operator)."""
        if _scalarlike(other):
            return self._scale(other)
        n = self.shape[-1]
        if issparse(other):
            if n != other.shape[0]:
                raise ValueError("matmul: dimension mismatch with signature (n,k=%d),(k=%d,m)->(n,m)"
                                 % (n, other.shape[0]))
            return self._product(other)
        wrap = isinstance(other, matrix) and self._matrix
        other = other.A if isinstance(other, matrix) else np.asanyarray(other)
        if other.ndim == 0 and other.dtype.kind == "O":
            return NotImplemented
        if other.ndim > 2:
            if self.format == "coo":
                _unsupported("sparse matmul rank")
            raise ValueError("could not interpret dimensions")
        column = other.ndim == 1 or other.shape[1] == 1
        if other.shape[0] != n:
            raise ValueError("matmul: dimension mismatch with signature (n,k=%d),(k=%d,%s"
                             % (n, other.shape[0], "1?)->(n,1?)" if column else "m)->(n,m)"))
        result = self._dense_product(other)
        return matrix(result) if wrap else result

    def _dense_product(self, other):
        """The product with a dense vector or matrix whose first dimension agrees."""
        if other.ndim == 2 and other.shape[1] == 1:
            return np.reshape(self._dense_product(other.ravel()), self.shape[:-1] + (1,))
        dtype = np.result_type(self.dtype, other.dtype)
        shape = self.shape[:-1] + other.shape[1:]
        other = other.astype(dtype, copy=False)
        if self.format == "dia":
            rows, cols, data = self._dia_triples()
            rows, cols = rows.tolist(), cols.tolist()
        elif self.format in ("lil", "dok", "bsr"):
            entries = list(self._entries())
            rows, cols = [e[0] for e in entries], [e[1] for e in entries]
            data = np.array([e[2] for e in entries], dtype=self.dtype)
        else:
            rows, cols = self._coordinate_lists()
            data = self.data
        data = data.astype(dtype, copy=False)
        if other.ndim == 1 and (dtype.kind in "biu" or dtype == np.float64):
            # (Python numbers don't warn)
            out, vector = [0] * (self.shape[0] if self.ndim == 2 else 1), other.tolist()
            for i, k, v in zip(rows, cols, data.tolist()):
                out[i] += v * vector[k]
            out = _gather(out, dtype)
            if not shape:
                out = out.reshape(shape)
        else:
            with np.errstate(over="ignore", invalid="ignore"):
                out = np.zeros(shape, dtype=dtype)
                for i, k, v in zip(rows, cols, data):
                    if self.ndim == 1:
                        out[...] += v * other[k]
                    else:
                        out[i] += v * other[k]
        if self.format == "coo" and not self._matrix and other.ndim == 1 and shape == (1,):
            return out[0]
        return out if shape else out[()]

    def _dia_triples(self):
        # Whole diagonals, including their stored zeros.
        width = min(self.shape[1], self.data.shape[1])
        if width * len(self.offsets) < 1000:
            which, rows, cols = [], [], []
            for t, k in enumerate(self.offsets.tolist()):
                stored = range(max(0, k), min(width, self.shape[0] + k))
                which.extend([t] * len(stored))
                rows.extend([j - k for j in stored])
                cols.extend(stored)
            rows, cols = np.array(rows, dtype=np.int64), np.array(cols, dtype=np.int64)
            return rows, cols, self.data[np.array(which, dtype=np.int64), cols]
        cols = np.arange(width)
        rows = cols - self.offsets[:, None]
        inside = (rows >= 0) & (rows < self.shape[0])
        return rows[inside], np.broadcast_to(cols, rows.shape)[inside], self.data[:, :len(cols)][inside]

    def _product(self, other):
        """The product with a sparse array whose first dimension agrees."""
        if self.format == other.format == "dia":
            return self._dia_product(other)
        if self.format not in ("csr", "csc", "bsr"):
            return self.tocsr()._product(other)
        dtype = np.result_type(self.dtype, other.dtype)
        if self.format == "bsr":
            m, _ = self.shape
            _, n = other.shape
            a, b = self, _to_blocks(other, (self.blocksize[1], other.blocksize[1] if other.format == "bsr" else 1))
            shape = m, n
        else:
            shape = self.shape[:-1] + other.shape[1:]
            a = self
            b = other.reshape((other.shape[0], 1)) if other.ndim == 1 else other
            b = b.asformat(self.format)
        # Accumulate a row (or, for CSC, a column) at a time. SciPy emits each in reverse order of the first
        # visit, omitting exact cancellations. Blocks come in the order of the first visit, zero or not.
        first, second = (b, a) if self.format == "csc" else (a, b)
        p, i, q, j = first.indptr.tolist(), first.indices.tolist(), second.indptr.tolist(), second.indices.tolist()
        r, inner, c = self.blocksize + (b.blocksize[1],) if self.format == "bsr" else (1, 1, 1)
        total = sum([q[k + 1] - q[k] for k in i])
        if not total and self.format != "bsr":
            return type(self)(shape, dtype=dtype) if shape else np.array(0, dtype=dtype)
        _workspace("Sparse matrix product", 96 * total * r * c)
        x, y = (_cells(s.data.astype(dtype).reshape(-1)) for s in (first, second))
        minor, values, ptr = [], [], [0]
        # (Python numbers don't warn)
        plain = dtype.kind in "biu" or dtype == np.float64
        with nullcontext() if plain else np.errstate(over="ignore", invalid="ignore"):
            for m in range(len(p) - 1):
                row = {}
                for t in range(p[m], p[m + 1]):
                    k = i[t]
                    if r == inner == c == 1:
                        v = x[t]
                        for u in range(q[k], q[k + 1]):
                            n = j[u]
                            row[n] = row.get(n, 0) + v * y[u]
                        continue
                    for u in range(q[k], q[k + 1]):
                        block = row.get(j[u])
                        if block is None:
                            block = row[j[u]] = [0] * (r * c)
                        for g in range(r):
                            for h in range(c):
                                for w in range(inner):
                                    block[g * c + h] += x[(t * r + g) * inner + w] * y[(u * inner + w) * c + h]
                keys = list(row)
                if r == inner == c == 1:
                    keys.reverse()
                    values.extend([row[n] for n in keys])
                else:
                    for n in keys:
                        values.extend(row[n])
                minor.extend(keys)
                ptr.append(len(minor))
        data, minor, ptr = _gather(values, dtype), np.array(minor, dtype=np.int64), np.array(ptr, dtype=np.int64)
        if r == inner == c == 1:
            keep = data != 0
            if not keep.all():
                data, minor, ptr = data[keep], minor[keep], _compact(ptr, keep)
        if not shape:
            return np.array(data[0] if len(data) else 0, dtype=dtype)
        if self.format == "bsr":
            data = data.reshape((-1, r, c))
        index = max(self._index, other._index, key=_width)
        if len(shape) == 2:
            return _pack(self, shape, data, minor, ptr, index)
        full = (self.shape[0] if self.ndim == 2 else 1, other.shape[1] if other.ndim == 2 else 1)
        return _pack(self, full, data, minor, ptr, index).tocsr().reshape(shape)

    def _rmatmul(self, other):
        if _scalarlike(other):
            return self._scale(other)
        if isinstance(other, matrix):
            flipped = other.T
        else:
            flipped = other.transpose() if hasattr(other, "transpose") else np.asarray(other).transpose()
        result = self.transpose()._matmul(flipped)
        if result is NotImplemented or not getattr(result, "ndim", 0):
            return result
        return result.T

    def __matmul__(self, other):
        if _scalarlike(other):
            raise ValueError("Scalar operands are not allowed, use '*' instead")
        return self._matmul(other)

    def __rmatmul__(self, other):
        if _scalarlike(other):
            raise ValueError("Scalar operands are not allowed, use '*' instead")
        return self._rmatmul(other)


def _pointwise(name):
    ufunc = getattr(np, name)

    def method(self):
        return self._dedupe()._unary(ufunc)
    method.__name__ = name
    method.__doc__ = "Apply numpy.%s, which maps zero to zero, to every stored element." % name
    return method


class _Data(_Sparse):
    """The elementwise functions of the formats with one array of values (not LIL and DOK)."""


for _name in ("sin", "tan", "arcsin", "arctan", "sinh", "tanh", "arcsinh", "arctanh", "rint", "sign", "expm1", "log1p",
              "deg2rad", "rad2deg", "floor", "ceil", "trunc", "sqrt"):
    setattr(_Data, _name, _pointwise(_name))


_reducers = {"max": lambda a: a.max(), "min": lambda a: a.min(),
             "nanmax": lambda a: np.fmax.reduce(a), "nanmin": lambda a: np.fmin.reduce(a)}


class _Numeric(_Data):
    def eliminate_zeros(self):
        keep = self.data != 0
        self.data = self.data[keep]
        if self.format == "coo":
            self.row, self.col = self.row[keep], self.col[keep]
        else:
            self.indices = self.indices[keep]
            self.indptr = _compact(self.indptr, keep).astype(self._index)

    def sum_duplicates(self):
        if not self.has_canonical_format:
            self._store(_ordered(_coalesce(self._entries()), self.format == "csc"), True)

    @property
    def has_canonical_format(self):
        if self.format == "coo":
            return self._canonical
        return self._sorted(True)

    def _extreme(self, op, axis, out, explicit, arg):
        if out is not None:
            raise ValueError("Sparse %s does not support an 'out' parameter." % ("arg" + op if arg else "min/max"))
        axis = self._axis(axis)
        width = self.shape[-1]
        n = self.shape[axis] if axis is not None else width * (self.shape[0] if self.ndim == 2 else 1)
        if n == 0:
            if arg:
                raise ValueError("Cannot apply arg%s to an empty matrix." % op)
            raise ValueError("zero-size array to reduction operation")
        # Duplicates are added up in the matrix that SciPy reduces: along an axis the one compressed for it, for the place among all
        # elements the COO one. That is this matrix itself only where it has the format already.
        a = self.asformat("csr" if axis else "csc") if axis is not None else self.tocoo() if arg else self
        a.sum_duplicates()
        groups = {}
        for i, j, v in a._entries():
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
                    return getattr(a, "arg" + op)()
                if missing is not None and np.isnan(a).any():
                    v = missing
                else:
                    v = positions[int(getattr(a, "arg" + op)())] if positions else 0
            else:
                v = _reducers[op](a) if positions else self.dtype.type(0)
            if axis is None:
                return v
            if arg:
                result[key] = v
            elif v != 0:
                entries.append((key, 0, v) if axis and self._matrix else (0, key, v))
        if arg:
            return self._reduce_result(result, axis, None)
        shape = (self.shape[1 - axis],)
        if self._matrix:
            shape = shape + (1,) if axis else (1,) + shape
        return _new("coo", self._matrix, shape, self.dtype, entries, self._index)

    def max(self, axis=None, out=None, *, explicit=False):
        return self._extreme("max", axis, out, explicit, False)

    def min(self, axis=None, out=None, *, explicit=False):
        return self._extreme("min", axis, out, explicit, False)

    def nanmax(self, axis=None, out=None, *, explicit=False):
        return self._extreme("nanmax", axis, out, explicit, False)

    def nanmin(self, axis=None, out=None, *, explicit=False):
        return self._extreme("nanmin", axis, out, explicit, False)

    def argmax(self, axis=None, out=None, *, explicit=False):
        return self._extreme("max", axis, out, explicit, True)

    def argmin(self, axis=None, out=None, *, explicit=False):
        return self._extreme("min", axis, out, explicit, True)


class _Compressed(_Numeric):
    def _sorted(self, strict):
        if len(self.indices) < 2:
            return True
        if len(self.indices) < 64:
            indices, start, step = self.indices.tolist(), 0, int(strict)
            for stop in self.indptr[1:].tolist():
                for t in range(start + 1, stop):
                    if indices[t] < indices[t - 1] + step:
                        return False
                start = stop
            return True
        steps = np.diff(self.indices.astype(np.int64))
        ends = self.indptr[1:-1]
        steps[ends[(ends > 0) & (ends < len(self.indices))] - 1] = 1
        return bool((steps >= int(strict)).all())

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


class _Blocks(_Compressed):
    """Block CSR, the result of kron with a dense right operand and of operations on it."""
    format = "bsr"

    def __init__(self, arg1, dtype=None):
        if not isinstance(arg1, tuple):
            _unsupported("general BSR construction")
        self._setup(arg1, dtype)
        self.blocksize = 1, 1
        self.data = np.zeros((0, 1, 1), dtype=self._dtype)
        self.indices = np.zeros(0, dtype=self._index)
        self.indptr = np.zeros(arg1[0] + 1, dtype=self._index)

    def _entries(self):
        m, n = self.blocksize
        for i in range(len(self.indptr) - 1):
            for x in range(m):
                for t in range(int(self.indptr[i]), int(self.indptr[i + 1])):
                    for y in range(n):
                        yield i*m + x, int(self.indices[t])*n + y, self.data[t, x, y]

    def copy(self):
        b = object.__new__(type(self))
        b.__dict__.update(self.__dict__)
        b.indices, b.indptr, b.data = self.indices.copy(), self.indptr.copy(), self.data.copy()
        return b

    def transpose(self, axes=None, copy=False):
        if axes is not None and axes != (1, 0):
            raise ValueError("Sparse matrices do not support an 'axes' parameter because swapping "
                             "dimensions is the only logical permutation.")
        r, c = self.blocksize
        major = np.repeat(np.arange(len(self.indptr) - 1), np.diff(self.indptr))
        order = np.argsort(self.indices, kind="stable")
        indptr = np.zeros(self.shape[1] // c + 1, dtype=np.int64)
        indptr[1:] = np.cumsum(np.bincount(self.indices, minlength=self.shape[1] // c))
        result = _pack(self, self.shape[::-1], self.data[order].transpose((0, 2, 1)), major[order], indptr, self._index)
        result.blocksize = (c, r)
        return result

    def _rearrange(self, order, data):
        major = np.repeat(np.arange(len(self.indptr) - 1), np.diff(self.indptr))[order]
        self.indices, self.data = self.indices[order], data
        self.indptr = np.concatenate([[0], np.cumsum(np.bincount(major, minlength=len(self.indptr) - 1))]
                                     ).astype(self._index)

    def eliminate_zeros(self):
        keep = (self.data != 0).any(axis=(1, 2))
        self._rearrange(keep, self.data[keep])

    def sort_indices(self):
        major = np.repeat(np.arange(len(self.indptr) - 1), np.diff(self.indptr))
        order = np.lexsort((self.indices, major))
        self._rearrange(order, self.data[order])

    def sum_duplicates(self):
        if not self.has_canonical_format:
            merged = _to_blocks(self.tocsr(), self.blocksize)
            self.indices, self.indptr, self.data = merged.indices, merged.indptr, merged.data

    def __getitem__(self, key):
        _unsupported("BSR indexing")

    def __setitem__(self, key, value):
        _unsupported("BSR indexing")

    def resize(self, *shape):
        if len(shape) == 1 and not np.isscalar(shape[0]):
            shape = shape[0]
        _shape(tuple(shape))
        _unsupported("BSR resize")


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
        if self.format == "bsr":
            unit = _coordinates(True, (1, n) if row else (n, 1), np.ones(1, dtype=self.dtype), np.array([0 if row else i]),
                                np.array([i if row else 0]), self._index)
            return unit.tocsr() @ self if row else self @ unit.tocsc()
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
        if self.format in ("dia", "bsr", "dok"):
            raise NotImplementedError("_getnnz over an axis is not implemented for %s format" % self.format.upper()
                                      + ("." if self.format == "dok" else ""))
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


class dia_array(_Data, sparray):
    format = "dia"


class lil_array(_Sparse, sparray):
    format = "lil"

    def __iadd__(self, other):
        self[:, :] = self + other
        return self

    def __isub__(self, other):
        self[:, :] = self - other
        return self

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

    def __add__(self, other):
        # A dictionary keeps its format, whatever the other operand's.
        dense = isinstance(other, matrix)
        if dense:
            other = other.A
        if isinstance(other, np.ndarray) and other.ndim:
            total = self.toarray() + other
            return matrix(total) if self._matrix or dense else total
        result = type(self)(self.shape, dtype=self.dtype)
        if _scalarlike(other):
            other = _operand(other)
            result._dtype = (np.zeros(1, dtype=self.dtype) * other).dtype
            if other == 0:
                # Only the stored entries, in SciPy's order.
                for key, v in sorted(self._dict.items(), key=lambda item: item[0]):
                    if v + other:
                        result._dict[int(key[0]), int(key[1])] = result.dtype.type(v + other)
                return result
            _workspace("Dense dictionary sum", 200 * self.shape[-1] * (self.shape[0] if self.ndim == 2 else 1))
            for i in range(self.shape[0] if self.ndim == 2 else 1):
                for j in range(self.shape[-1]):
                    v = self._dict.get((i, j), 0) + other
                    if v:
                        result._dict[i, j] = result.dtype.type(v)
            return result
        if issparse(other):
            if other.shape != self.shape:
                raise ValueError("Matrix dimensions are not equal.")
            result._dtype = np.result_type(self.dtype, other.dtype)
            result._dict = dict(self._dict)
            zero = result.dtype.type(0)
            with np.errstate(over="ignore"):
                for i, j, v in other._entries():
                    # (making a NumPy integer is slow, and an old key keeps its own)
                    key = (i, j) if (i, j) in result._dict else (self._index(i), self._index(j))
                    result._dict[key] = result._dict.get(key, zero) + v
            return result
        return NotImplemented

    def items(self):
        return self._dict.items() if self.ndim == 2 else {int(j): v for (i, j), v in self._dict.items()}.items()

    def keys(self):
        return self._dict.keys() if self.ndim == 2 else {int(j): v for (i, j), v in self._dict.items()}.keys()

    def values(self):
        return self._dict.values()

    def __len__(self):
        return len(self._dict)

    def __contains__(self, key):
        return (key if self.ndim == 2 else (0, key)) in self._dict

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


class bsr_array(_Blocks, sparray):
    pass


class coo_matrix(spmatrix, _Numeric):
    format = "coo"


class csr_matrix(spmatrix, _Compressed):
    format = "csr"


class csc_matrix(spmatrix, _Compressed):
    format = "csc"


class dia_matrix(spmatrix, _Data):
    format = "dia"


class lil_matrix(spmatrix, _Sparse):
    format = "lil"
    getrowview = lil_array.getrowview
    __iadd__, __isub__ = lil_array.__iadd__, lil_array.__isub__


class dok_matrix(spmatrix, _Dictionary):
    pass


class bsr_matrix(spmatrix, _Blocks):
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
