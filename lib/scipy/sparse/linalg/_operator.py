"""Linear maps with SciPy 1.18's vector, matrix and adjoint conventions."""

import numpy as np
from _numpy import _admit_work
from .._arrays import issparse


def _unsupported(what):
    raise NotImplementedError("scipy.sparse.linalg: %s is not in Sagebrush's scipy yet" % what)


def _is_scalar(x):
    return np.isscalar(x) or isinstance(x, np.ndarray) and x.ndim == 0


def _conj(x):
    # (np.conj, unlike the method, makes a boolean array int8)
    return x.conjugate() if issparse(x) else np.conj(x)


def _dense(A):
    if isinstance(A, LinearOperator):
        m, n = A.shape
        _admit_work(16 * (m * n + n), "dense LinearOperator")
        # Apply to one basis vector at a time. In particular a subclass's
        # _matvec may only work for flat vectors (the ARPACK tutorial).
        out = np.empty((m, n), dtype=A.dtype)
        for j in range(n):
            e = np.zeros(n, dtype=A.dtype)
            e[j] = 1
            out[:, j] = A.matvec(e)
        return out
    if hasattr(A, "toarray"):
        _admit_work(16 * A.shape[0] * (A.shape[1] if A.ndim == 2 else 1), "dense sparse array")
        A = A.toarray()
    return np.asarray(A)


class LinearOperator:
    """A linear map defined by matrix-vector products or subclass methods.

    Call LinearOperator(shape, matvec, rmatvec=None, matmat=None, dtype=None)
    or initialize a subclass with super().__init__(dtype, shape).
    """

    ndim = 2
    __array_ufunc__ = None
    __array_priority__ = 1000

    def __new__(cls, *args, **kwargs):
        if cls is LinearOperator:
            cls = _CustomLinearOperator
        return object.__new__(cls)

    def __init__(self, dtype, shape):
        self.dtype = None if dtype is None else np.dtype(dtype)
        self.shape = tuple(shape)
        if len(self.shape) < 2 or any(not isinstance(n, (int, np.integer)) or n < 0 for n in self.shape):
            raise ValueError(f"invalid shape {self.shape!r} (must be at least 2-d)")
        if len(self.shape) > 2:
            _unsupported("batched operators")

    def __repr__(self):
        m, n = self.shape
        dt = "unspecified dtype" if self.dtype is None else "dtype=" + str(self.dtype)
        return f"<{m}x{n} {type(self).__name__} with {dt}>"

    def _matvec(self, x):
        return self._matmat(x.reshape(-1, 1))

    def _rmatvec(self, x):
        if type(self)._adjoint is LinearOperator._adjoint:
            raise NotImplementedError
        return self.H.matvec(x)

    def _columns(self, x, reverse):
        m = self.shape[1 if reverse else 0]
        f = self.rmatvec if reverse else self.matvec
        if not x.shape[1]:
            return np.empty((m, 0), dtype=self.dtype)
        _admit_work(32 * m * x.shape[1], "LinearOperator columns")
        return np.column_stack([f(col) for col in x.T])

    def _matmat(self, x):
        return self._columns(x, False)

    def _rmatmat(self, x):
        return self._columns(x, True)

    def _apply(self, x, reverse, matrix):
        if not (matrix and issparse(x)):
            x = np.asarray(x)
        m, n = self.shape[::-1] if reverse else self.shape
        if matrix:
            if x.ndim < 2:
                raise ValueError(f"Expected at least 2-d ndarray or matrix, not {x.ndim}-d")
            if x.shape[-2] != n:
                raise ValueError(f"Dimension mismatch: {self.shape}, {x.shape}")
            f = self._rmatmat if reverse else self._matmat
            batch = x.shape[:-2]
            out = batch + (m, x.shape[-1])
        else:
            column = x.shape == (n, 1)
            if not column and x.shape[-1:] != (n,):
                raise ValueError(f"Dimension mismatch: `x` must have a shape ending in `({n},)`, "
                                 f"or shape `({n}, 1)`. Given shape: {x.shape}")
            f = self._rmatvec if reverse else self._matvec
            batch = () if column else x.shape[:-1]
            out = (m, 1) if column else batch + (m,)
        if batch:
            _admit_work(32 * int(np.prod(out)), "LinearOperator batch")
            rows = x.reshape((int(np.prod(batch)),) + x.shape[len(batch):])
            return np.asarray([f(row) for row in rows]).reshape(out)
        result = f(x)
        return result if issparse(result) else np.asarray(result).reshape(out)

    def matvec(self, x):
        return self._apply(x, False, False)

    def rmatvec(self, x):
        return self._apply(x, True, False)

    def matmat(self, X):
        return self._apply(X, False, True)

    def rmatmat(self, X):
        return self._apply(X, True, True)

    def dot(self, x):
        if isinstance(x, LinearOperator):
            return _ProductLinearOperator(self, x)
        if _is_scalar(x):
            return _ScaledLinearOperator(self, x)
        if not issparse(x):
            x = np.asarray(x)
        n = self.shape[1]
        if x.ndim == 1 and x.size == n:
            return self.matvec(x)
        if x.ndim >= 2 and x.shape[-2] == n:
            return self.matmat(x)
        raise ValueError(f"Dimension mismatch: array input `x` must have shape `({n},)` or a shape "
                         f"ending in `({n}, K)` for some integer `K`. Given shape: {x.shape}")

    __call__ = dot
    __mul__ = dot

    def __matmul__(self, other):
        if _is_scalar(other):
            raise ValueError("Scalar operands are not allowed, use '*' instead")
        return self.dot(other)

    def __rmatmul__(self, other):
        if _is_scalar(other):
            raise ValueError("Scalar operands are not allowed, use '*' instead")
        return self.rdot(other)

    def __rmul__(self, other):
        return self.rdot(other)

    def rdot(self, x):
        """x @ self, through the transpose."""
        if isinstance(x, LinearOperator):
            return _ProductLinearOperator(x, self)
        if _is_scalar(x):
            return _ScaledLinearOperator(self, x)
        if not issparse(x):
            x = np.asarray(x)
        m = self.shape[0]
        if x.shape == (m,):
            return self.T.matvec(x)
        if x.ndim < 2 or x.shape[-1] != m:
            raise ValueError(f"Dimension mismatch: `x` must have shape `({m},)` or a shape ending in `(K, {m})` "
                             f"for some integer `K`. Given shape: {x.shape}.")
        if x.ndim == 2:
            return self.T.matmat(x.T).T
        return self.T.matmat(x.swapaxes(-1, -2)).swapaxes(-1, -2)

    def __add__(self, other):
        if not isinstance(other, LinearOperator):
            return NotImplemented
        return _SumLinearOperator(self, other)

    def __truediv__(self, other):
        if not _is_scalar(other):
            raise ValueError("Can only divide a linear operator by a scalar.")
        return _ScaledLinearOperator(self, 1.0 / other)

    def __neg__(self):
        return self * -1

    def __sub__(self, other):
        return self + (-other)

    def _adjoint(self):
        return _AdjointLinearOperator(self)

    def adjoint(self):
        return self._adjoint()

    def transpose(self):
        return _TransposedLinearOperator(self)

    H = property(adjoint)
    T = property(transpose)


class _CustomLinearOperator(LinearOperator):
    def __init__(self, shape, matvec, rmatvec=None, matmat=None, dtype=None, rmatmat=None):
        super().__init__(dtype, shape)
        self._mv, self._rmv = matvec, rmatvec
        self._mm, self._rmm = matmat, rmatmat
        if self.dtype is None:
            self.dtype = self.matvec(np.zeros(self.shape[1], dtype=np.int8)).dtype

    def _matvec(self, x):
        return self._mv(x)

    def _rmatvec(self, x):
        if self._rmv is None:
            raise NotImplementedError("rmatvec is not defined")
        return self._rmv(x)

    def _matmat(self, x):
        return self._mm(x) if self._mm is not None else super()._matmat(x)

    def _rmatmat(self, x):
        return self._rmm(x) if self._rmm is not None else super()._rmatmat(x)

    def _adjoint(self):
        return LinearOperator(self.shape[::-1], self._rmv, self._mv, self._rmm, self.dtype, self._mm)


class MatrixLinearOperator(LinearOperator):
    def __init__(self, A):
        super().__init__(A.dtype, A.shape)
        self.A = A
        self._adj = None

    def _matmat(self, x):
        return self.A @ x

    def _rmatmat(self, x):
        if issparse(self.A):
            if self.A.dtype.kind != "c":
                return self.A.T @ x
            # Transpose first: a LIL or DOK transpose keeps its format, and its conjugate is CSR.
        return _conj(self.A.T) @ x

    def _rmatvec(self, x):
        return self._rmatmat(x)

    def _adjoint(self):
        if self._adj is None:
            self._adj = _AdjointMatrixOperator(self)
        return self._adj


class _AdjointLinearOperator(LinearOperator):
    def __init__(self, op):
        super().__init__(op.dtype, op.shape[::-1])
        self.op = op

    def _matvec(self, x):
        return self.op.rmatvec(x)

    def _rmatvec(self, x):
        return self.op.matvec(x)

    def _matmat(self, x):
        return self.op.rmatmat(x)

    def _rmatmat(self, x):
        return self.op.matmat(x)

    def _adjoint(self):
        return self.op


class _AdjointMatrixOperator(_AdjointLinearOperator):
    def _adjoint(self):
        return MatrixLinearOperator(self.op.A)


class _TransposedLinearOperator(LinearOperator):
    def __init__(self, op):
        super().__init__(op.dtype, op.shape[::-1])
        self.op = op

    def _matvec(self, x):
        return _conj(self.op.rmatvec(_conj(x)))

    def _rmatvec(self, x):
        return _conj(self.op.matvec(_conj(x)))

    def _matmat(self, x):
        return _conj(self.op.rmatmat(_conj(x)))

    def _rmatmat(self, x):
        return _conj(self.op.matmat(_conj(x)))


class _ProductLinearOperator(LinearOperator):
    def __init__(self, A, B):
        if A.shape[1] != B.shape[0]:
            raise ValueError(f"cannot multiply {A} and {B}: shape mismatch")
        super().__init__(np.result_type(A.dtype, B.dtype), (A.shape[0], B.shape[1]))
        self.args = (A, B)

    def _matvec(self, x):
        return self.args[0].matvec(self.args[1].matvec(x))

    def _rmatvec(self, x):
        return self.args[1].rmatvec(self.args[0].rmatvec(x))

    def _matmat(self, x):
        return self.args[0].matmat(self.args[1].matmat(x))

    def _rmatmat(self, x):
        return self.args[1].rmatmat(self.args[0].rmatmat(x))

    def _adjoint(self):
        A, B = self.args
        return B.H @ A.H


class _SumLinearOperator(LinearOperator):
    def __init__(self, A, B):
        if A.shape != B.shape:
            raise ValueError(f"cannot add {A} and {B}: shape mismatch")
        super().__init__(np.result_type(A.dtype, B.dtype), A.shape)
        self.args = (A, B)

    def _matvec(self, x):
        return self.args[0].matvec(x) + self.args[1].matvec(x)

    def _rmatvec(self, x):
        return self.args[0].rmatvec(x) + self.args[1].rmatvec(x)

    def _matmat(self, x):
        return self.args[0].matmat(x) + self.args[1].matmat(x)

    def _rmatmat(self, x):
        return self.args[0].rmatmat(x) + self.args[1].rmatmat(x)

    def _adjoint(self):
        A, B = self.args
        return A.H + B.H


class _ScaledLinearOperator(LinearOperator):
    def __init__(self, A, scale):
        if not np.isscalar(scale):
            raise ValueError("scalar expected as alpha")
        if isinstance(A, _ScaledLinearOperator):
            A, first = A.args
            scale = scale * first
        super().__init__(np.result_type(scale, A.dtype), A.shape)
        self.args = (A, scale)

    def _matvec(self, x):
        return self.args[1] * self.args[0].matvec(x)

    def _rmatvec(self, x):
        return self.args[1].conjugate() * self.args[0].rmatvec(x)

    def _matmat(self, x):
        return self.args[1] * self.args[0].matmat(x)

    def _rmatmat(self, x):
        return self.args[1].conjugate() * self.args[0].rmatmat(x)

    def _adjoint(self):
        A, scale = self.args
        return A.H * scale.conjugate()


def aslinearoperator(A):
    """Return A as a LinearOperator, retaining an existing operator."""
    if isinstance(A, LinearOperator):
        return A
    if issparse(A):
        return MatrixLinearOperator(A)
    if isinstance(A, np.ndarray) or hasattr(A, "toarray"):
        return MatrixLinearOperator(np.atleast_2d(_dense(A)))
    if hasattr(A, "shape") and hasattr(A, "matvec"):
        return LinearOperator(A.shape, A.matvec, getattr(A, "rmatvec", None),
                              getattr(A, "matmat", None), getattr(A, "dtype", None),
                              getattr(A, "rmatmat", None))
    raise TypeError("type not understood")
