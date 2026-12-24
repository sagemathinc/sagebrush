"""Construction and extraction of sparse arrays."""
import numpy as np
from ._arrays import (bsr_array, bsr_matrix, coo_matrix, dia_array, dia_matrix, issparse,
                      sparray, _new, _shape, _unsupported, _workspace)

_default = object()


def _diags(cls, diagonals, offsets, shape, format, dtype):
    if np.isscalar(offsets):
        if len(diagonals) and not np.isscalar(diagonals[0]):
            raise ValueError("Different number of diagonals and offsets.")
        offsets, diagonals = [offsets], [diagonals]
    if len(diagonals) != len(offsets):
        raise ValueError("Different number of diagonals and offsets.")
    diagonals = [np.atleast_1d(d) for d in diagonals]
    offsets = [int(k) for k in offsets]
    if shape is None:
        n = len(diagonals[0]) + abs(offsets[0])
        shape = (n, n)
    m, n = shape
    if dtype is None or dtype is _default:
        inferred = np.result_type(*(d.dtype for d in diagonals))
        dtype = float if dtype is _default and inferred.kind in "biu" else inferred
    width = max(min(m + k, n - k) + max(0, k) for k in offsets)
    data = np.zeros((len(offsets), max(0, width)), dtype=dtype)
    for t, (k, d) in enumerate(zip(offsets, diagonals)):
        start = max(0, k)
        size = min(m + k, n - k, min(m, n))
        if size < 0:
            raise ValueError("Offset %d (index %d) out of bounds" % (k, t))
        if len(d) != 1 and len(d) < size:
            raise ValueError("Diagonal length (index %d: %d at offset %d) does not agree with array size %s."
                             % (t, len(d), k, shape))
        if size:
            data[t, start:start + size] = d[0] if len(d) == 1 else d[:size]
    return cls((data, offsets), shape=shape).asformat(format)


def diags_array(diagonals, /, *, offsets=0, shape=None, format=None, dtype=_default):
    return _diags(dia_array, diagonals, offsets, shape, format, dtype)


def diags(diagonals, offsets=0, shape=None, format=None, dtype=_default):
    return _diags(dia_matrix, diagonals, offsets, shape, format, dtype)


def eye(m, n=None, k=0, dtype=float, format=None):
    return diags([1], k, (m, m if n is None else n), format, dtype)


def eye_array(m, n=None, *, k=0, dtype=float, format=None):
    return diags_array([1], offsets=k, shape=(m, m if n is None else n), format=format, dtype=dtype)


def identity(n, dtype="d", format=None):
    return eye(n, dtype=dtype, format=format)


def _random(matrix, shape, density, format, dtype, rng, random_state, sampler):
    shape = _shape(shape)
    if not 0 <= density <= 1:
        raise ValueError("density expected to be 0 <= density <= 1")
    if rng is not None and random_state is not None:
        name = "random" if matrix else "random_array"
        raise TypeError(name + "() got multiple values for argument now known as `rng`. Specify one of `rng` or `random_state`.")
    if rng is not None:
        rng = np.random.default_rng(rng)
    elif hasattr(random_state, "choice"):
        rng = random_state
    else:
        rng = np.random.RandomState(random_state) if random_state is not None else np.random
    rows = shape[0] if len(shape) == 2 else 1
    total = rows * shape[-1]
    size = int(round(total * density))
    indices = rng.choice(total, size=size, replace=False)
    dtype = np.dtype(float if dtype is None else dtype)
    if sampler is not None:
        values = sampler(size) if matrix else sampler(size=size)
        values = values.astype(dtype)
        if values.size != size:
            raise ValueError("all index and data arrays must have the same length")
        if values.ndim != 1:
            raise ValueError("coordinates and data arrays must be 1-D")
    elif dtype.kind in "iu":
        info = np.iinfo(dtype)
        draw = rng.integers if hasattr(rng, "integers") else rng.randint
        values = draw(info.min, info.max, size=size, dtype=dtype)
    else:
        values = rng.uniform(size=size)
        if dtype.kind == "c":
            values = values + 1j * rng.uniform(size=size)
    # The sample is drawn in Fortran order.
    return _new("coo", matrix, shape, dtype,
                ((int(i) % rows, int(i) // rows, v) for i, v in zip(indices, values))).asformat(format)


def random(m, n, density=0.01, format="coo", dtype=None, *args, rng=_default, data_rvs=None, random_state=_default):
    # The sixth positional argument still uses the legacy RandomState.
    if len(args) > 2:
        raise TypeError("random() takes at most 7 positional arguments")
    if args:
        if random_state is not _default:
            raise TypeError("random() got multiple values for argument 'random_state'")
        random_state = args[0]
        if len(args) == 2:
            if data_rvs is not None:
                raise TypeError("random() got multiple values for argument 'data_rvs'")
            data_rvs = args[1]
    if rng is not _default and random_state is not _default:
        raise TypeError("random() got multiple values for argument now known as `rng`. Specify one of `rng` or `random_state`.")
    return _random(True, (m, n), density, format, dtype, None if rng is _default else rng,
                   None if random_state is _default else random_state, data_rvs)


def random_array(shape, *, density=0.01, format="coo", dtype=None, rng=None, data_sampler=None, random_state=None):
    return _random(False, shape, density, format, dtype, rng, random_state, data_sampler)


def _sparse(a):
    return a if issparse(a) else coo_matrix(a)


def _blocks(blocks, format, dtype, array):
    if not blocks or not blocks[0] or any(len(row) != len(blocks[0]) for row in blocks):
        raise ValueError("blocks must be 2-D")
    sizes = [[None] * len(blocks), [None] * len(blocks[0])]
    formats, types, parts = set(), [], []
    for i, row in enumerate(blocks):
        for j, a in enumerate(row):
            if a is None:
                formats.add(None)
                continue
            a = _sparse(a)
            if a.ndim == 1:
                a = a.reshape(1, -1).asformat(a.format)
            array = array or isinstance(a, sparray)
            formats.add(a.format)
            types.append(a.dtype)
            parts.append((i, j, a))
            for axis, pos in enumerate((i, j)):
                if sizes[axis][pos] not in (None, a.shape[axis]):
                    dims = {sizes[axis][pos], a.shape[axis]}
                    raise ValueError("Mismatching dimensions along axis %d: %s" % (axis, dims))
                sizes[axis][pos] = a.shape[axis]
    if format is None:
        format = next(iter(formats)) if formats in ({"csr"}, {"csc"}) else "coo"
    common = np.result_type(*types) if types else np.dtype(float)
    # Cast before adding duplicates.
    cast = np.dtype(common if dtype is None else dtype).type
    offsets = [[0], [0]]
    for seq, dims in zip(offsets, sizes):
        for n in dims:
            seq.append(seq[-1] + (n or 0))
    entries = ((x + offsets[0][i], y + offsets[1][j], v)
               for i, j, a in parts for x, y, v in a._entries())
    shape = offsets[0][-1], offsets[1][-1]
    if formats == {format} and format in ("csr", "csc") and 1 in (len(sizes[0]), len(sizes[1])):
        # A stack of one compressed format keeps repeated entries and their order.
        major = 1 if format == "csc" else 0
        stack = _new(format, not array, shape, common, sorted(entries, key=lambda e: e[major]), raw=True)
        return stack if dtype is None else stack.astype(dtype, copy=False)
    return _new(format, not array, shape, cast, ((i, j, cast(v)) for i, j, v in entries))


def block_array(blocks, *, format=None, dtype=None):
    return _blocks(blocks, format, dtype, True)


def hstack(blocks, format=None, dtype=None):
    return _blocks([blocks], format, dtype, False)


def vstack(blocks, format=None, dtype=None):
    return _blocks([[b] for b in blocks], format, dtype, False)


def kron(A, B, format=None):
    matrix = not isinstance(A, sparray) and not isinstance(B, sparray)
    a, b = _sparse(A), _sparse(B)
    if b.format == "dia":
        # (its nnz counts zeros on the diagonals)
        b = b.tocoo()
    if a.ndim != 2 or b.ndim != 2:
        _unsupported("kron with sparse vectors")
    m, n = b.shape
    shape = (m * a.shape[0], n * a.shape[1])
    dtype = np.result_type(a.dtype, b.dtype)
    if not a.nnz or not b.nnz:
        # SciPy's empty product is float64 whatever the operands.
        return _new(format or "coo", matrix, shape, float, [])
    if format in (None, "bsr") and 2 * b.nnz >= m * n:
        a = a.tocsr()
        result = object.__new__(bsr_matrix if matrix else bsr_array)
        result._setup(shape, dtype, a._index)
        result.blocksize = b.shape
        result.indices, result.indptr = a.indices.copy(), a.indptr.copy()
        result.data = a.data.reshape(-1, 1, 1) * b.toarray()
        return result
    _workspace("Kronecker product entries", 96 * a.nnz * b.nnz)
    entries = ((i*m + x, j*n + y, v*w) for i, j, v in a._entries() for x, y, w in b._entries())
    return _new(format or "coo", matrix, shape, dtype, entries)


def find(A):
    a = _sparse(A).tocoo(copy=True)
    a.sum_duplicates()
    a.eliminate_zeros()
    return a.row, a.col, a.data


def _triangle(a, k, format, lower):
    a = _sparse(a)
    if a.ndim == 1:
        raise ValueError("mismatching number of index arrays for shape; got 2, expected 1")
    entries = ((i, j, v) for i, j, v in a._entries() if (j - i <= k if lower else j - i >= k))
    return _new(format or "coo", a._matrix, a.shape, a.dtype, entries, a._index)


def tril(A, k=0, format=None):
    return _triangle(A, k, format, True)


def triu(A, k=0, format=None):
    return _triangle(A, k, format, False)


def save_npz(file, matrix, compressed=True):
    _unsupported("save_npz")


def load_npz(file):
    _unsupported("load_npz")
