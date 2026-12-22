"""Matrix-free Krylov solvers with SciPy 1.18 calling conventions.

CG and BiCGSTAB use recurrence residuals. GMRES and MINRES check the
unpreconditioned residual. M acts as an approximate inverse.

Deliberate differences from SciPy 1.18:
* Invalid GMRES restart=0 or maxiter<=0 and unknown string x0 raise
  ValueError instead of UnboundLocalError.
* MINRES keeps iterating if ill conditioning hides a large true residual.
* For b=0 with x0, undamped LSQR returns the minimizer with solved status.
* LSMR supports damped complex problems.
"""

import operator as _operator
import numpy as _np
import _numcore_krylov as _core
from . import _admit_work, _shape, _unsupported, issparse as _issparse


class LinearOperator:
    """A linear map described by its shape and matrix-vector products."""

    ndim = 2
    __array_priority__ = 10.1

    def __init__(self, shape, matvec=None, rmatvec=None, matmat=None, dtype=None, rmatmat=None, xp=None):
        if xp is not None and xp is not _np:
            _unsupported("linalg.LinearOperator with a non-NumPy namespace")
        # The subclass API also accepts super().__init__(dtype, shape).
        if type(self) is not LinearOperator and isinstance(matvec, (tuple, list)):
            dtype, shape, matvec = shape, matvec, None
        self.shape = _shape(shape)
        self._kind = "_CustomLinearOperator" if type(self) is LinearOperator else type(self).__name__
        if matvec is not None:
            self._matvec = matvec
        if rmatvec is not None:
            self._rmatvec = rmatvec
        self._forward, self._reverse = matmat, rmatmat
        if dtype is None:
            dtype = self.matvec(_np.zeros(self.shape[1], dtype=_np.int8)).dtype
        self.dtype = _np.dtype(dtype)

    def __repr__(self):
        m, n = self.shape
        return f"<{m}x{n} {self._kind} with dtype={self.dtype}>"

    def __getattr__(self, name):
        if name.startswith("_"):
            raise AttributeError(name)
        _unsupported("linalg.LinearOperator." + name)

    def _matvec(self, x):
        _unsupported("linalg.LinearOperator without matvec")

    def _rmatvec(self, x):
        _unsupported("linalg.LinearOperator without rmatvec")

    def _vector(self, x, reverse):
        x = _np.asarray(x)
        m, n = self.shape[::-1] if reverse else self.shape
        if x.shape not in ((n,), (n, 1)):
            raise ValueError(f"Dimension mismatch: `x` must have a shape ending in "
                             f"`({n},)`, or shape `({n}, 1)`. Given shape: {x.shape}")
        f = self._rmatvec if reverse else self._matvec
        return _np.asarray(f(x)).reshape((m,) if x.ndim == 1 else (m, 1))

    def matvec(self, x):
        return self._vector(x, False)

    def rmatvec(self, x):
        return self._vector(x, True)

    def _matrix(self, x, reverse):
        x = _np.asarray(x)
        m, n = self.shape[::-1] if reverse else self.shape
        if x.ndim < 2:
            raise ValueError(f"Expected at least 2-d ndarray or matrix, not {x.ndim}-d")
        if x.ndim != 2 or x.shape[0] != n:
            raise ValueError(f"Dimension mismatch: {self.shape}, {x.shape}")
        f = self._reverse if reverse else self._forward
        if f is not None:
            return f(x)
        if not x.shape[1]:
            return _np.empty((m, 0), dtype=_np.result_type(x.dtype, self.dtype))
        _admit_work(32 * m * x.shape[1], "LinearOperator.matmat")
        return _np.column_stack([self._vector(x[:, j], reverse) for j in range(x.shape[1])])

    def matmat(self, X):
        return self._matrix(X, False)

    def rmatmat(self, X):
        return self._matrix(X, True)

    def __add__(self, other):
        if not isinstance(other, LinearOperator):
            _unsupported("linalg.LinearOperator addition with a non-operator")
        if self.shape != other.shape:
            raise ValueError(f"cannot add {self} and {other}: shape mismatch")
        return LinearOperator(self.shape, lambda v: self.matvec(v) + other.matvec(v),
                              lambda v: self.rmatvec(v) + other.rmatvec(v),
                              dtype=_np.result_type(self.dtype, other.dtype))

    __radd__ = __add__

    def __neg__(self):
        return self * -1

    def __sub__(self, other):
        return self + (-other)

    def __truediv__(self, other):
        if not _np.isscalar(other):
            _unsupported("linalg.LinearOperator division by a non-scalar")
        return self * (1 / other)

    def dot(self, x):
        if _np.isscalar(x):
            return LinearOperator(self.shape, lambda v: x * self.matvec(v),
                                  lambda v: _np.conj(x) * self.rmatvec(v),
                                  dtype=_np.result_type(self.dtype, x))
        if isinstance(x, LinearOperator) or _issparse(x):
            _unsupported("linalg.LinearOperator product with a non-dense operand")
        a = _np.asarray(x)
        n = self.shape[1]
        if a.shape == (n,):
            return self.matvec(a)
        if a.ndim >= 2 and a.shape[-2] == n:
            return self.matmat(a)
        raise ValueError(f"Dimension mismatch: array input `x` must have shape `({n},)` "
                         f"or a shape ending in `({n}, K)` for some integer `K`. Given shape: {a.shape}")

    __call__ = dot
    __mul__ = dot

    def __rmul__(self, x):
        return self.dot(x) if _np.isscalar(x) else self.__rmatmul__(x)

    def __matmul__(self, x):
        if _np.isscalar(x):
            raise ValueError("Scalar operands are not allowed, use '*' instead")
        return self.dot(x)

    def __rmatmul__(self, x):
        if _np.isscalar(x):
            raise ValueError("Scalar operands are not allowed, use '*' instead")
        a = _np.asarray(x)
        m = self.shape[0]
        if not a.ndim or a.shape[-1] != m:
            raise ValueError(f"Dimension mismatch: `x` must have shape `({m},)` "
                             f"or a shape ending in `(K, {m})` for some integer `K`. Given shape: {a.shape}.")
        return (self.T @ a.T).T

    def adjoint(self):
        return LinearOperator(self.shape[::-1], self.rmatvec, self.matvec, self.rmatmat, self.dtype, self.matmat)

    def transpose(self):
        return LinearOperator(self.shape[::-1], lambda x: _np.conj(self.rmatvec(_np.conj(x))),
                              lambda x: _np.conj(self.matvec(_np.conj(x))), dtype=self.dtype)

    H = property(adjoint)
    T = property(transpose)


def aslinearoperator(A):
    if isinstance(A, LinearOperator):
        return A
    if _issparse(A):
        def adjoint(x):
            return _np.conj(A.T @ _np.conj(x))
        op = LinearOperator(A.shape, A.dot, adjoint, A.dot, A.dtype, adjoint)
        op._kind = "MatrixLinearOperator"
        return op
    if hasattr(A, "shape") and hasattr(A, "matvec"):
        return LinearOperator(A.shape, A.matvec, getattr(A, "rmatvec", None), getattr(A, "matmat", None),
                              getattr(A, "dtype", None), getattr(A, "rmatmat", None))
    if not isinstance(A, _np.ndarray):
        raise TypeError("type not understood")
    a = _np.atleast_2d(A)
    if a.ndim != 2:
        raise ValueError("array must have ndim <= 2")

    def adjoint(x):
        return _np.conj(a.T @ _np.conj(x))
    op = LinearOperator(a.shape, a.dot, adjoint, a.dot, a.dtype, adjoint)
    op._kind = "MatrixLinearOperator"
    return op


class _Operator:
    def __init__(self, A, shift=0.0):
        self.A, self.shift = A, shift

    def times(self, x):
        y = self.A.matvec(x)
        return y - self.shift * x if self.shift else y

    def ctimes(self, x):
        return self.A.rmatvec(x)


class _Inverse:
    def __init__(self, M=None):
        self.ops = M is not None
        self.M = M

    def solve(self, x, keep=False):
        return self.M.matvec(x) if self.ops else x

    def csolve(self, x):
        return self.M.rmatvec(x) if self.ops else x


def _vectors(A, b, x0, extra=0, least=False):
    m, n = A.shape
    b = _np.asarray(b)
    if not least and b.shape not in ((m,), (m, 1)):
        raise ValueError(f"shapes of A {A.shape} and b {b.shape} are incompatible")
    if least and b.shape not in ((m,), (m, 1)):
        A.rmatvec(b)
    dtype = _np.result_type(A.dtype if A.dtype.kind in "fc" else float,
                            b.dtype if b.dtype.kind in "fc" else float)
    if least:
        dtype = _np.result_type(dtype, _np.float64)
    if dtype.kind not in "fc":
        _unsupported("linalg solver dtype " + str(dtype))
    # Short recurrences, including product temporaries, and GMRES's
    # additional basis and Hessenberg arrays (double precision).
    _admit_work((16 if dtype.kind == "c" else 8) * (32 * max(m, n) + extra), "Krylov workspace")
    if x0 is None:
        x = _np.zeros(n, dtype=dtype)
    else:
        x = _np.asarray(x0)
        if least and x.shape not in ((n,), (n, 1)):
            A.matvec(x)
        if x.shape not in ((n,), (n, 1)):
            raise ValueError(f"shapes of A {A.shape} and x0 {x.shape} are incompatible")
        if _np.iscomplexobj(x) and dtype.kind != "c":
            _unsupported("linalg complex x0 with real inputs")
        x = x.astype(dtype).reshape(-1)
    return b.astype(dtype).reshape(-1), x


def _square(method, A, b, x0, rtol, atol, maxiter, M, callback, shift=0.0,
            restart=None, callback_type=None, check=False):
    A = aslinearoperator(A)
    n = A.shape[0]
    if n != A.shape[1]:
        raise ValueError(f"expected square matrix, but got shape={(A.shape,)}")
    if M is not None:
        M = aslinearoperator(M)
        if M.shape != A.shape:
            raise ValueError("matrix and preconditioner have different shapes")
    limit = (5 if method == "minres" else 10) * n if maxiter is None else _operator.index(maxiter)
    extra = 0
    if method == "gmres":
        restart = 20 if restart is None else _operator.index(restart)
        if restart <= 0:
            raise ValueError("restart must be positive")
        restart = min(n, restart)
        extra = (restart + 1) * (n + restart + 4)
    P = _Inverse(M)
    if isinstance(x0, str):
        if x0 != "Mb":
            raise ValueError("unknown initial guess")
        x0 = P.solve(_np.asarray(b).reshape(-1))
    b, x = _vectors(A, b, x0, extra)
    if atol is None or atol == "legacy" or atol < 0:
        raise ValueError(f"'scipy.sparse.linalg.{method}' called with invalid `atol`={atol}; "
                         "if set, `atol` must be a real, non-negative number.")
    # Keep the system's dtype for the result and the breakdown tolerance,
    # but do not round a converged iterate before checking its residual.
    dtype = b.dtype
    if dtype in (_np.dtype("float32"), _np.dtype("complex64")):
        work = _np.complex128 if dtype.kind == "c" else _np.float64
        b, x = b.astype(work), x.astype(work)
    op = _Operator(A, shift)
    if method == "minres":
        if _np.iscomplexobj(b) or _np.iscomplexobj(shift):
            _unsupported("linalg.minres for complex inputs")
        if check:
            for product, name in ((op.times, "matrix"), (P.solve, "preconditioner")):
                v = product(b)
                if not _np.allclose(_core._dot(v, v), _core._dot(b, product(v))):
                    raise ValueError("non-symmetric " + name)
    normb = _core._norm(b)
    if normb == 0:
        return _np.zeros_like(x, dtype=dtype), 0
    target = max(float(atol), float(rtol) * normb)
    if method == "gmres":
        if limit <= 0:
            raise ValueError("maxiter must be positive")
        legacy = callback is not None and callback_type in (None, "legacy")
        result = _core._gmres(op, b, target / normb, restart, limit, P, x, n, None, _np.matmul,
                              callback, callback_type, target, limit if legacy else None)
        x, flag = result[:2]
        info = 0 if flag == 0 else limit
    elif method == "minres":
        if limit <= 0:
            return x.astype(dtype, copy=False), 0
        # A negative relative tolerance leaves only machine precision
        # and exact Lanczos termination as successful stopping tests.
        tol = _np.finfo(dtype).eps if rtol < 0 else rtol
        x, flag = _core._minres(op, b, tol, limit, P, x, None, callback, atol)[:2]
        if flag == 5:
            raise ValueError("indefinite preconditioner")
        info = 0 if flag == 0 else limit
    else:
        x, info = _core._cg_steps(op, b, target, limit, P, x, callback, method == "bicgstab",
                                  _np.finfo(dtype).eps)
    return x.astype(dtype, copy=False), info


def cg(A, b, x0=None, *, rtol=1e-5, atol=0.0, maxiter=None, M=None, callback=None):
    return _square("cg", A, b, x0, rtol, atol, maxiter, M, callback)


def minres(A, b, x0=None, *, rtol=1e-5, shift=0.0, maxiter=None, M=None, callback=None, show=False, check=False):
    if show:
        _unsupported("linalg.minres(show=True)")
    return _square("minres", A, b, x0, rtol, 0.0, maxiter, M, callback, shift=shift, check=check)


def bicgstab(A, b, x0=None, *, rtol=1e-5, atol=0.0, maxiter=None, M=None, callback=None):
    return _square("bicgstab", A, b, x0, rtol, atol, maxiter, M, callback)


def gmres(A, b, x0=None, *, rtol=1e-5, atol=0.0, restart=None, maxiter=None, M=None,
          callback=None, callback_type=None):
    if callback_type not in (None, "legacy", "pr_norm", "x"):
        raise ValueError("Unknown callback_type: %r" % callback_type)
    return _square("gmres", A, b, x0, rtol, atol, maxiter, M, callback,
                   restart=restart, callback_type=callback_type)


def _least(method, A, b, damp, atol, btol, conlim, limit, show, x0, calc_var=False):
    if show:
        _unsupported("linalg." + method + "(show=True)")
    A = aslinearoperator(A)
    m, n = A.shape
    b, x = _vectors(A, b, x0, least=True)
    if limit is None:
        limit = 2 * n if method == "lsqr" else min(m, n)
    limit = _operator.index(limit)
    op = _Operator(A)
    stats = _core._LeastSquares(op, b, x, damp, atol, btol, conlim, method, calc_var)
    if method == "lsqr":
        if not damp and stats.bnorm == 0 and limit > 0 and x.any():
            # The zero vector solves the homogeneous problem exactly.
            # Measure the correction from the supplied starting point.
            return _np.zeros_like(x), 1, 0, 0., 0., 0., 0., 0., _core._norm(x), stats.var
        return _core._lsqr(op, b, 0.0, limit, _Inverse(), x, None, stats)
    result = _core._lsmr(op, b, limit, _Inverse(), x, stats)
    # LSMR updates the supplied floating iterate in place on a copy.
    if x0 is not None and _np.asarray(x0).dtype.kind == result[0].dtype.kind:
        return (result[0].astype(_np.asarray(x0).dtype, copy=False),) + result[1:]
    return result


def lsqr(A, b, damp=0.0, atol=1e-6, btol=1e-6, conlim=1e8, iter_lim=None, show=False, calc_var=False, x0=None):
    return _least("lsqr", A, b, damp, atol, btol, conlim, iter_lim, show, x0, calc_var)


def lsmr(A, b, damp=0.0, atol=1e-6, btol=1e-6, conlim=1e8, maxiter=None, show=False, x0=None):
    return _least("lsmr", A, b, damp, atol, btol, conlim, maxiter, show, x0)


def spsolve(A, b, permc_spec=None, use_umfpack=True):
    _unsupported("linalg.spsolve (sparse LU requires the MATLAB runtime)")


def __getattr__(name):
    if name.startswith("_"):
        raise AttributeError(name)
    _unsupported("linalg." + name)


try:
    __import__("_not_yet").install(__name__)
except ImportError:
    pass
