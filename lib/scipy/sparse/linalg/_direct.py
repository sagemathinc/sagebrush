"""Reusable column-oriented sparse LU, with SciPy's SuperLU interface."""

import math
import operator
import warnings
from heapq import heappush, heappop
import numpy as np
from numpy.linalg import LinAlgError
from .._arrays import SparseEfficiencyWarning, csc_array, issparse, _new, _workspace
from ._operator import _unsupported
from ._ordering import blocks, inverse, ordering


class MatrixRankWarning(UserWarning):
    """Warning for exactly singular matrices."""


_umfpack = None
# spsolve asks its kernel from this order on: there it saves more than it costs to load.  What the kernel leaves (other
# types, matrices that are singular or that rounding can't tell from such) and smaller systems go through _factor.
_KERNEL_ROWS = 64


def use_solver(**kwargs):
    """Choose the default sparse solver. The optional UMFPACK is absent."""
    global _umfpack
    if "useUmfpack" in kwargs:
        _umfpack = bool(kwargs["useUmfpack"])
    if _umfpack is None:
        raise AttributeError("'_thread._local' object has no attribute 'u'")
    if _umfpack and "assumeSortedIndices" in kwargs:
        raise NameError("name 'umfpack' is not defined")


def _solver(enabled):
    global _umfpack
    if _umfpack is None:
        _umfpack = False
    if enabled and _umfpack:
        raise RuntimeError("Scikits.umfpack not installed.")


def _prepare(A, name):
    solve = name == "spsolve"
    if not issparse(A) or not (A.format == "csc" or solve and A.format == "csr"):
        A = csc_array(A)
        msg = ("spsolve requires A be CSC or CSR matrix format" if solve
               else name + " converted its input to CSC format")
        warnings.warn(msg, SparseEfficiencyWarning, stacklevel=3)
    A.sum_duplicates()
    if A.dtype.kind in "biu":
        A = A.astype(np.float32 if A.dtype.itemsize <= 2 else np.float64)
    m, n = A.shape
    if m != n:
        if solve:
            raise ValueError(f"matrix must be square (has shape {A.shape})")
        raise ValueError("can only factor square matrices")
    return A


def _enum(key, value, values):
    if isinstance(value, int) and 0 <= value < len(values):
        return values[value]
    if isinstance(value, str):
        for name in values:
            if value.upper().replace("_", "") == name.replace("_", ""):
                return name
    raise ValueError("invalid value for '%s' parameter" % key)


def _options(ilu, spec, threshold, relax, panel, options, drop=None, fill=None, rule=None):
    opts = dict(ColPerm=spec, DiagPivotThresh=threshold, Relax=relax, PanelSize=panel)
    if ilu:
        opts.update(ILU_DropTol=drop, ILU_FillFactor=fill, ILU_DropRule=rule)
    if options is not None:
        opts.update(options)
    if opts["ColPerm"] == "NATURAL":
        opts["SymmetricMode"] = True
    spec = "COLAMD"
    threshold = 0.1 if ilu else 1.
    relax = 10
    for key, value in opts.items():
        if value is None:
            continue
        if key == "ColPerm":
            spec = _enum(key, value, ("NATURAL", "MMD_ATA", "MMD_AT_PLUS_A", "COLAMD"))
        elif key in ("Equil", "SymmetricMode", "PivotGrowth", "ConditionNumber", "PrintStat",
                     "ReplaceTinyPivot", "SolveInitialized", "RefineInitialized"):
            if not isinstance(value, bool):
                raise ValueError("value not a boolean")
        elif key == "IterRefine":
            _enum(key, value, ("NOREFINE", "SINGLE", "DOUBLE", "EXTRA"))
        elif key in ("PanelSize", "Relax"):
            v = operator.index(value)
            if key == "Relax":
                relax = v
        elif key in ("DiagPivotThresh", "ILU_DropTol", "ILU_FillFactor"):
            if isinstance(value, (str, bytes)):
                raise TypeError("must be real number, not " + type(value).__name__)
            v = float(value)
            if key == "DiagPivotThresh":
                threshold = v
        elif key == "ILU_DropRule":
            rules = value.split(",") if isinstance(value, str) else value
            for r in rules:
                _enum(key, r.strip(), ("BASIC", "PROWS", "COLUMN", "AREA", "SECONDARY", "DYNAMIC", "INTERP"))
        elif key in ("Fact", "Trans", "RowPerm", "ILU_Norm", "ILU_MILU", "ILU_FillTol", "ILU_MILU_Dim"):
            _unsupported("SuperLU option " + key)
        else:
            raise TypeError("this function got an unexpected keyword argument '%s'" % key)
    return spec, threshold, relax, opts.get("SymmetricMode", False)


def _magnitude(x):
    size = abs(x.real) + abs(x.imag)
    # SuperLU's comparisons pass over NaN, so it never becomes a pivot.
    return size if size == size else 0.


def _divide(a, b):
    # SuperLU's complex division scales by the larger component. The
    # imaginary branch wins ties, including for a zero right hand side.
    if type(b) is complex:
        if abs(b.real) > abs(b.imag):
            r = b.imag / b.real
            den = b.real + r * b.imag
            return complex((a.real + a.imag*r) / den, (a.imag - a.real*r) / den)
        r = b.real / b.imag
        den = b.imag + r * b.real
        return complex((a.real*r + a.imag) / den, (a.imag*r - a.real) / den)
    return a / b


def _singular(dtype, ilu, structural):
    if ilu and structural:
        prefix = {"float32": "s", "float64": "d", "complex64": "c", "complex128": "z"}[dtype.name]
        line = 151 if dtype.kind == "c" else 149
        raise RuntimeError("[0]: matrix is singular at line %d in file "
                           "../scipy/sparse/linalg/_dsolve/SuperLU/SRC/ilu_%spivotL.c\n" % (line, prefix))
    raise RuntimeError("Factor is exactly singular")


# Primes that are 1 modulo 4, each with a square root of -1 modulo it.
_PRIMES = (2306357536224822053, 1152026554633685142), (2305843009213693693, 966685122347009555)


def _residue(v, prime, root):
    if type(v) is complex:
        return (_residue(v.real, prime, root) + root * _residue(v.imag, prime, root)) % prime
    p, q = v.as_integer_ratio()
    return p * pow(q, -1, prime) % prime


def _exactly_singular(columns, order, chosen):
    """Whether the matrix with these entries, taken without rounding, is singular. A singular matrix is always found.
    Another one is only taken for singular if both primes divide its determinant, and that chance is negligible."""
    if not all(math.isfinite(v.real) and math.isfinite(v.imag) for c in columns for v in c.values()):
        return False
    return all(_singular_modulo(columns, order, chosen, *p) for p in _PRIMES)


def _singular_modulo(columns, order, chosen, prime, root):
    """Elimination modulo the prime, with the pivots already chosen where it can."""
    pivots, used, lower = [], {}, []
    for k, j in enumerate(order):
        work = {i: _residue(complex(v) if isinstance(v, (complex, np.complexfloating)) else float(v), prime, root)
                for i, v in columns[j].items()}
        pending = [used[i] for i in work if i in used]
        pending.sort()
        while pending:
            t = heappop(pending)
            value = work.pop(pivots[t])
            if value:
                for i, scale in lower[t].items():
                    if i not in work and i in used:
                        heappush(pending, used[i])
                    work[i] = (work.get(i, 0) - value * scale) % prime
        work = {i: v for i, v in work.items() if v}
        if not work:
            return True
        pivot = chosen[k] if k < len(chosen) and chosen[k] in work else next(iter(work))
        scale = pow(work.pop(pivot), -1, prime)
        pivots.append(pivot)
        used[pivot] = k
        lower.append({i: v * scale % prime for i, v in work.items()})
    return False


def _factor(A, options, ilu=False):
    spec, threshold, relax, symmetric = options
    n = A.shape[0]
    _workspace("Sparse LU ordering", 1024*n + 256*A.nnz)
    columns = [{} for _ in range(n)]
    single = A.dtype.name in ("float32", "complex64")
    for i, j, v in A._entries():
        columns[j][i] = v if single else v.item()
    if any(not c for c in columns) or len(set(i for c in columns for i in c)) < n:
        _singular(A.dtype, ilu, True)
    order, parent = ordering(columns, spec, symmetric)
    lower, upper = [], []
    pivots, used = [], {}
    count = 0
    starts = []
    independent = True
    tied = lost = False
    eps = float(np.finfo(A.dtype).eps)
    # A left-looking factorization. Each column visits only the prior
    # pivots it reaches through L. Keep row IDs until all pivots are known.
    for first, end in blocks(parent, relax):
        starts.extend([first] * (end - first))
        pool = list(dict.fromkeys(i for j in order[first:end] for i in columns[j] if i not in used))
        if len(pool) != end - first or any(i in used for j in order[first:end] for i in columns[j]):
            independent = False
            if ilu:
                _unsupported("spilu dropping between supernodes")
        for k in range(first, end):
            j = order[k]
            work = columns[j].copy()
            pending = []
            for i in work:
                if i in used:
                    heappush(pending, used[i])
            u = {}
            dots = {}
            while pending:
                t = heappop(pending)
                value = work.pop(pivots[t])
                u[t] = value
                for i, scale in lower[t].items():
                    if i not in work and i in used:
                        heappush(pending, used[i])
                    # Below the diagonal block GEMV accumulates first,
                    # then subtracts. Sequential subtraction can turn an
                    # exactly zero pivot into a small nonzero one or vice versa.
                    if A.dtype.name == "float64" and i not in used and t >= first:
                        if value and scale:
                            dots[i] = math.sumprod((value, 1.), (scale, dots.get(i, 0.)))
                    else:
                        work[i] = work.get(i, 0) - value * scale
            for i, v in dots.items():
                work[i] = work.get(i, 0) - v
            for i in work:
                if i not in pool:
                    pool.append(i)
            if not pool:
                _singular(A.dtype, ilu, True)
            pivot = max(pool, key=lambda i: _magnitude(work.get(i, 0)))
            largest = _magnitude(work.get(pivot, 0))
            if not largest and any(work.get(i, 0) != work.get(i, 0) for i in pool):
                _singular(A.dtype, ilu, False)
            # In a cancellation across several updates, the last bit
            # depends on BLAS reduction order and can change the rank.
            if (len(u) > 2 and largest <= eps * sum(map(_magnitude, u.values()))
                    and any(sum(bool(v and lower[t].get(i)) for t, v in u.items()) > 1 for i in pool)):
                if _exactly_singular(columns, order, pivots):
                    _singular(A.dtype, ilu, False)
                _unsupported("SuperLU roundoff-sensitive pivot cancellation")
            if not largest:
                _singular(A.dtype, ilu, False)
            if _magnitude(work.get(j, 0)) and _magnitude(work[j]) >= threshold * largest:
                pivot = j
            elif u and any(i != pivot and largest - _magnitude(work.get(i, 0)) <= eps * largest
                           for i in pool):
                # Rounding decides which row SuperLU takes. Each choice solves
                # the system, but only one gives its factors.
                tied = True
            # What the pivot was subtracted from tells how much of it is rounding.
            before = float(_magnitude(columns[j].get(pivot, 0))) + sum(
                float(_magnitude(v)) * float(_magnitude(lower[t].get(pivot, 0))) for t, v in u.items())
            size = float(_magnitude(work[pivot]))
            lost = lost or size <= 8 * n * eps * before < math.inf
            pos = pool.index(pivot)
            pool[0], pool[pos] = pool[pos], pool[0]
            pool.pop(0)
            diag = work[pivot]
            u[k] = diag
            pivots.append(pivot)
            used[pivot] = k
            # SuperLU scales a real column by the reciprocal pivot.
            if A.dtype.kind == "c":
                l = {i: work.get(i, 0) / diag for i in pool}
            else:
                scale = 1. / diag
                l = {i: work.get(i, 0) * scale for i in pool}
            # Consecutive columns with the same remaining L pattern
            # extend a fundamental supernode even outside a relaxed leaf.
            if (not ilu and k == first and k and end == first + 1
                    and lower[-1].keys() == work.keys()):
                starts[k] = starts[k-1]
            lower.append(l)
            upper.append(u)
            start = starts[k]
            if ilu:
                above = sum(t < start for t in u)
            else:
                above = sum(t - starts[t] + 1 for t in u if t < start and starts[t+1] != starts[t])
            count += above + k - start + 1 + len(l) + 1
            _workspace("Sparse LU factors", 1024*n + 256*(A.nnz + count))
    if tied:
        # Rounding may hide that the matrix is singular, and SuperLU sees it or
        # not with the pivots it takes. (Without ties the pivots are SuperLU's:
        # it solves A x = b then for many singular A if there is a solution.)
        if _exactly_singular(columns, order, pivots):
            _singular(A.dtype, ilu, False)
        if lost:
            _unsupported("SuperLU tied pivots in a matrix that is singular to working precision")
    lower = [{used[i]: v for i, v in col.items() if v != 0} for col in lower]
    # In general the supernodal storage count also depends on panel
    # boundaries. Keep the solution and explicit factors usable even when
    # this internal count cannot be recovered from the pattern.
    if not independent:
        dense = all(len(col) == n for col in columns)
        band = all(all(abs(i-j) <= 1 for i in col) for j, col in enumerate(columns))
        # A single lower border without branching has no competing
        # supernode segments, even if isolated columns occur in between.
        parents = [i for i in parent if i < n]
        border = (spec == "NATURAL" and pivots == order and len(set(parents)) == len(parents)
                  and all(all(i <= j or i == n-1 for i in col) for j, col in enumerate(columns)))
        if not (dense or band or border):
            count = None
    return SuperLU(A.dtype, order, pivots, lower, upper, count, starts, tied)


class SuperLU:
    """Reusable PAQ = LU decomposition. Public CSC factors are snapshots."""
    __module__ = "builtins"

    def __init__(self, dtype, order, pivots, lower, upper, count, starts, tied=False):
        self._dtype = dtype
        self._order, self._pivots = order, pivots
        self._tied = tied
        self._perm_r = np.array(inverse(pivots), dtype=np.int32)
        self.perm_c = np.array(inverse(order), dtype=np.int32)
        self.shape = (len(order), len(order))
        self._count = count
        self._starts = starts
        self._lower, self._upper = lower, upper
        self._L = self._U = None

    def _chosen(self):
        if self._tied:
            _unsupported("SuperLU tied off-diagonal pivots after elimination")

    @property
    def perm_r(self):
        self._chosen()
        return self._perm_r

    @property
    def nnz(self):
        self._chosen()
        if self._count is None:
            _unsupported("SuperLU nnz for interacting supernodes")
        return self._count

    def _matrix(self, columns, unit):
        entries = [(i, j, v) for j, col in enumerate(columns) for i, v in col.items() if v != 0]
        if unit:
            entries.extend((j, j, 1) for j in range(len(columns)))
        return _new("csc", False, self.shape, self._dtype, entries, canonical=True)

    @property
    def L(self):
        self._chosen()
        if self._L is None:
            self._L = self._matrix(self._lower, True)
        return self._L

    @property
    def U(self):
        self._chosen()
        if self._U is None:
            self._U = self._matrix(self._upper, False)
        return self._U

    def _forward_single(self, x):
        # STRSM works in power-of-two row panels. Within a panel each
        # substitution rounds once. Earlier panels contribute a dot product.
        start = 0
        while start < len(x):
            end = start + 1
            while end < len(x) and self._starts[end] == start:
                end += 1
            sums = {}
            j = start
            while j < end:
                stop = j + min(8, 1 << ((end - j).bit_length() - 1))
                for t in range(j, stop):
                    if t in sums:
                        x[t] -= sums[t]
                for t in range(j, stop):
                    for i, v in self._lower[t].items():
                        product = float(v) * float(x[t])
                        if i < stop or i >= end:
                            x[i] = np.float32(float(x[i]) - product)
                        else:
                            sums[i] = np.float32(float(sums.get(i, 0)) + product)
                j = stop
            start = end

    def solve(self, rhs, trans="N"):
        """Solve A x = rhs, or its transpose (T) or adjoint (H)."""
        if not isinstance(rhs, np.ndarray):
            what = "None" if rhs is None else type(rhs).__name__
            raise TypeError("argument 1 must be numpy.ndarray, not " + what)
        if not isinstance(trans, str) or len(trans) != 1:
            what = ("a string of length %d" % len(trans) if isinstance(trans, str) else
                    "None" if trans is None else type(trans).__name__)
            raise TypeError("argument 2 must be a unicode character, not " + what)
        trans = trans.upper()
        if trans not in ("N", "T", "H"):
            raise ValueError("trans must be N, T, or H")
        if rhs.ndim > 2:
            raise ValueError("object too deep for desired array")
        if rhs.ndim == 0:
            raise ValueError("object of too small depth for desired array")
        if not np.can_cast(rhs.dtype, self._dtype):
            raise TypeError("Cannot cast array data from %r to %r according to the rule 'safe'"
                            % (rhs.dtype, self._dtype))
        n = self.shape[0]
        if rhs.shape[0] != n:
            raise ValueError("b is of incompatible size")
        _workspace("Sparse LU right hand side", 128 * n)
        out = np.empty(rhs.shape, dtype=self._dtype, order="F")
        source, dest = self._pivots, self._order
        if trans != "N":
            source, dest = dest, source
        single = self._dtype.name in ("float32", "complex64")
        if self._dtype.name == "float32":
            def sub(a, b, c):
                return np.float32(float(a) - float(b) * float(c))
        else:
            def sub(a, b, c):
                if type(a) is float and a and b and c:
                    return math.sumprod((a, -b), (1., c))
                return a - b * c
        def op(v):
            if trans != "H":
                return v
            return self._dtype.type(v.conjugate()) if single else v.conjugate()

        for c in range(1 if rhs.ndim == 1 else rhs.shape[1]):
            b = rhs if rhs.ndim == 1 else rhs[:, c]
            x = [self._dtype.type(b[i]) for i in source]
            if not single:
                x = [v.item() for v in x]
            if trans == "N":
                if self._dtype.name == "float32":
                    self._forward_single(x)
                else:
                    for j, col in enumerate(self._lower):
                        for i, v in col.items():
                            x[i] = sub(x[i], v, x[j])
                for j in reversed(range(n)):
                    col = self._upper[j]
                    if self._starts[j] < j or (j + 1 < n and self._starts[j+1] == j):
                        x[j] *= 1. / col[j]
                    else:
                        x[j] = _divide(x[j], col[j])
                    for i, v in col.items():
                        if i != j:
                            x[i] = sub(x[i], v, x[j])
            else:
                for j, col in enumerate(self._upper):
                    for i, v in col.items():
                        if i != j:
                            x[j] -= op(v) * x[i]
                    x[j] = _divide(x[j], op(col[j]))
                for j in reversed(range(n)):
                    for i, v in self._lower[j].items():
                        x[j] -= op(v) * x[i]
            for i, v in zip(dest, x):
                out[i if rhs.ndim == 1 else (i, c)] = v
        return out


def splu(A, permc_spec=None, diag_pivot_thresh=None, relax=None, panel_size=None, options=None):
    """Compute a reusable sparse LU factorization."""
    A = _prepare(A, "splu")
    return _factor(A, _options(False, permc_spec, diag_pivot_thresh, relax, panel_size, options))


def spilu(A, drop_tol=None, fill_factor=None, drop_rule=None, permc_spec=None,
          diag_pivot_thresh=None, relax=None, panel_size=None, options=None):
    """Incomplete LU for independent supernodes with no external fill."""
    A = _prepare(A, "spilu")
    opts = _options(True, permc_spec, diag_pivot_thresh, relax, panel_size, options,
                    drop_tol, fill_factor, drop_rule)
    return _factor(A, opts, True)


def factorized(A):
    """Return a solve function sharing one factorization across calls."""
    _solver(True)
    return splu(A).solve


def spsolve(A, b, permc_spec=None, use_umfpack=True):
    """Solve a square system for a vector or block of right hand sides."""
    A = _prepare(A, "spsolve")
    if not issparse(b):
        b = np.asarray(b)
    dtype = np.promote_types(A.dtype, b.dtype)
    A = A.astype(dtype, copy=False)
    b = b.astype(dtype, copy=False)
    if b.shape[0] != A.shape[0]:
        raise ValueError(f"matrix - rhs dimension mismatch ({A.shape} - {b.shape[0]})")
    vector = b.ndim == 1 or b.ndim == 2 and b.shape[1] == 1
    _solver(vector and use_umfpack)
    if issparse(b):
        if not vector:
            solve = factorized(A)
            if b.format != "csc":
                warnings.warn("spsolve is more efficient when sparse b is in the CSC matrix format",
                              SparseEfficiencyWarning, stacklevel=2)
                b = b.tocsc()
            entries = []
            for j in range(b.shape[1]):
                x = solve(b[:, j].toarray().ravel())
                entries.extend((i, j, v) for i, v in enumerate(x) if v != 0)
            return _new(A.format, A._matrix, b.shape, dtype, entries)
        b = b.toarray()
    if b.ndim > 2:
        raise ValueError("object too deep for desired array")
    opts = _options(False, permc_spec, None, None, None, None)
    csr = A.format == "csr"

    def kernel(any_pivot):
        if dtype != np.float64 or A.shape[0] < _KERNEL_ROWS or not b.size:
            return None
        try:
            from _packs import linprog_basis_lu as _side
            return _side.solve(A.indptr, A.indices, A.data, b, csr, any_pivot)
        except (ImportError, RuntimeError):  # (its files aren't here)
            return None
    x = kernel(False)
    if x is not None:
        return x.ravel() if vector else x
    try:
        lu = _factor(A.T if csr else A, opts)
    except NotImplementedError:
        # (not singular, but which factors SuperLU has is decided by rounding: any will do here)
        x = kernel(True)
        if x is None:
            raise
    except RuntimeError as e:
        if str(e) != "Factor is exactly singular":
            raise
        warnings.warn("Matrix is exactly singular", MatrixRankWarning, stacklevel=2)
        x = np.full(b.shape, np.nan, dtype=dtype)
    else:
        x = lu.solve(b, "T" if csr else "N")
    return x.ravel() if vector else x


def spsolve_triangular(A, b, lower=True, overwrite_A=False, overwrite_b=False, unit_diagonal=False):
    """Solve a sparse triangular system for a vector or block of right hand sides."""
    if not issparse(A) or A.format not in ("csc", "csr"):
        warnings.warn("CSC or CSR matrix format is required. Converting to CSC matrix.",
                      SparseEfficiencyWarning, stacklevel=2)
        A = csc_array(A)
    lower = bool(lower)
    n = A.shape[0]
    if n != A.shape[1]:
        raise ValueError(f"A must be a square matrix but its shape is {A.shape}.")
    diag = A.diagonal()
    if unit_diagonal:
        diag = np.ones_like(diag)
    elif np.any(diag == 0):
        raise LinAlgError("A is singular: zero entry on diagonal.")
    b = np.asanyarray(b)
    if b.ndim not in (1, 2):
        raise ValueError(f"b must have 1 or 2 dims but its shape is {b.shape}.")
    if b.shape[0] != n:
        raise ValueError("The size of the dimensions of A must be equal to the size of the first "
                         f"dimension of b but the shape of A is {A.shape} and the shape of b is {b.shape}.")
    with np.errstate(over="ignore"):
        scale = 1 / diag
    if unit_diagonal:
        scale = diag
    dtype = np.promote_types(np.promote_types(scale.dtype, np.float32), b.dtype)
    if dtype.name not in ("float32", "float64", "complex64", "complex128"):
        raise TypeError("nzvals is not of a type supported by SuperLU")
    _workspace("Sparse triangular solve", 1024*n + 256*A.nnz)
    columns = [{} for _ in range(n)]
    for i, j, v in A._entries():
        if i != j:
            old = columns[j].get(i, 0)
            columns[j][i] = old or v if A.dtype.kind == "b" else old + v
    columns = [{i: v for i, v in col.items() if v != 0} for col in columns]
    if any(i < j if lower else i > j for j, col in enumerate(columns) for i in col):
        # SciPy documents this error but returns wrong numbers instead.
        raise LinAlgError("A is not triangular: nonzero entry %s the diagonal."
                          % ("above" if lower else "below"))
    b = b.astype(dtype)

    # As in SciPy, solve with the columns of A divided by their diagonal
    # entries, then divide the solution. A CSR matrix is solved by rows,
    # as the transpose of a CSC matrix.
    byrow = A.format == "csr"
    single = dtype.name in ("float32", "complex64")
    half, unit = [{} for _ in range(n)], []
    with np.errstate(all="ignore"):
        for j, col in enumerate(columns):
            one = dtype.type(1)
            unit.append({j: one if single else one.item()})
            for i, v in col.items():
                v = dtype.type(v * scale[j])
                half[i if byrow else j][j if byrow else i] = v if single else v.item()
        if lower != byrow:
            factors = half, unit
        else:
            factors = [{} for _ in range(n)], [{**col, **unit[j]} for j, col in enumerate(half)]
        order = list(range(n))
        x = SuperLU(dtype, order, order, *factors, None, order).solve(b, "T" if byrow else "N")
        if not unit_diagonal:
            x = x * scale.reshape((n,) + (1,) * (b.ndim - 1))
    if not np.isfinite(x).all():
        # A tiny diagonal entry has no finite reciprocal, but the solution
        # may be finite. Divide by the entries themselves.
        x = b
        for j in range(n) if lower else reversed(range(n)):
            if not unit_diagonal:
                if dtype.kind == "c":
                    # Python's division scales, so |diag[j]|**2 can't underflow.
                    x[j] = np.array([complex(v) / complex(diag[j]) for v in x[j].ravel()]).reshape(x[j].shape)
                else:
                    x[j] = x[j] / diag[j]
            for i, v in columns[j].items():
                x[i] = x[i] - v * x[j]
    return x
