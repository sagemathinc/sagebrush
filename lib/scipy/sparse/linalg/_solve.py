"""Iterative solvers apply the operator directly. Direct operations densify."""

import numpy as np
from scipy import linalg
from _numpy import _admit_work
from .._arrays import csc_array, csr_array, csr_matrix, issparse
from ._operator import _dense, _unsupported, aslinearoperator


def _system(A, b, x0, M, rtol, atol, method):
    A = aslinearoperator(A)
    n = A.shape[0]
    if A.shape != (n, n):
        raise ValueError(f"expected square matrix, but got shape={(A.shape,)}")
    if M is not None:
        M = aslinearoperator(M)
        if M.shape != A.shape:
            raise ValueError("matrix and preconditioner have different shapes")
    pre = (lambda v: v) if M is None else M.matvec
    b = np.asarray(b)
    dtype = np.result_type(A.dtype, b.dtype)
    if dtype.kind not in "fc":
        dtype = np.dtype(float)
    _admit_work(n * 16 * 20, "iterative linear solve")

    def vector(v, name):
        v = np.asarray(v)
        if v.shape not in ((n,), (n, 1)):
            raise ValueError(f"shapes of A {A.shape} and {name} {v.shape} are incompatible")
        return v.astype(dtype).reshape(n)

    b = vector(b, "b")
    if x0 is None:
        x = np.zeros_like(b)
    elif isinstance(x0, str) and x0 == "Mb":
        x = pre(b).copy()
    else:
        x = vector(x0, "x0")
    if atol is None or atol == "legacy" or atol < 0:
        raise ValueError(f"'scipy.sparse.linalg.{method}' called with invalid `atol`={atol}; "
                         "if set, `atol` must be a real, non-negative number.")
    return A.matvec, b, x, pre, max(float(atol), rtol * np.linalg.norm(b))


def cg(A, b, x0=None, *, rtol=1e-5, atol=0., maxiter=None, M=None, callback=None):
    """Conjugate gradients for a positive definite Hermitian system."""
    # Hestenes and Stiefel, with a left preconditioner.
    mv, b, x, pre, tol = _system(A, b, x0, M, rtol, atol, "cg")
    if not b.any():
        return b, 0
    if maxiter is None:
        maxiter = 10 * b.size
    r = b - mv(x) if x.any() else b.copy()
    for i in range(maxiter):
        if np.linalg.norm(r) < tol:
            return x, 0
        z = pre(r)
        rho = np.vdot(r, z)
        p = z.copy() if i == 0 else z + (rho / old) * p
        q = mv(p)
        alpha = rho / np.vdot(p, q)
        x += alpha * p
        r -= alpha * q
        old = rho
        if callback is not None:
            callback(x)
    return x, maxiter


def bicgstab(A, b, x0=None, *, rtol=1e-5, atol=0., maxiter=None, M=None, callback=None):
    """Stabilized biconjugate gradients for a general square system."""
    # Van der Vorst's BiCGSTAB with right preconditioning.
    mv, b, x, pre, tol = _system(A, b, x0, M, rtol, atol, "bicgstab")
    if not b.any():
        return b, 0
    if maxiter is None:
        maxiter = 10 * b.size
    tiny = np.finfo(b.real.dtype).eps ** 2
    r = b - mv(x) if x.any() else b.copy()
    shadow = r.copy()
    for i in range(maxiter):
        if np.linalg.norm(r) < tol:
            return x, 0
        rho = np.vdot(shadow, r)
        if abs(rho) < tiny:
            return x, -10
        if i:
            if abs(omega) < tiny:
                return x, -11
            p = r + (rho / old) * (alpha / omega) * (p - omega * v)
        else:
            p = r.copy()
        z = pre(p)
        v = mv(z)
        den = np.vdot(shadow, v)
        if den == 0:
            return x, -11
        alpha = rho / den
        s = r - alpha * v
        if np.linalg.norm(s) < tol:
            return x + alpha * z, 0
        y = pre(s)
        t = mv(y)
        omega = np.vdot(t, s) / np.vdot(t, t)
        x += alpha * z + omega * y
        r = s - omega * t
        old = rho
        if callback is not None:
            callback(x)
    return x, maxiter


def gmres(A, b, x0=None, *, rtol=1e-5, atol=0., restart=None, maxiter=None, M=None,
          callback=None, callback_type=None):
    """Restarted GMRES with left preconditioning. Return (solution, info)."""
    # Saad and Schultz: Arnoldi projection, minimizing the residual over
    # the current Krylov basis. Solve the small Hessenberg problem directly.
    if callback_type is None:
        callback_type = "legacy"
    if callback_type not in ("legacy", "x", "pr_norm"):
        raise ValueError(f"Unknown callback_type: {callback_type!r}")
    if callback is None:
        callback_type = None
    mv, b, x, pre, tol = _system(A, b, x0, M, rtol, atol, "gmres")
    if not b.any():
        return b, 0
    n = b.size
    restart = min(n, 20 if restart is None else restart)
    if maxiter is None:
        maxiter = 10 * n
    if restart <= 0 or maxiter <= 0:
        _unsupported("nonpositive GMRES restart or iteration count")
    _admit_work(16 * (restart + 1) * (n + 5 * restart + 1), "GMRES basis")
    Q = np.empty((n, restart + 1), dtype=b.dtype)
    H = np.zeros((restart + 1, restart), dtype=b.dtype)
    rhs = np.zeros(restart + 1, dtype=b.dtype)
    eps = np.finfo(b.real.dtype).eps
    inner = 0
    bnorm = np.linalg.norm(b)
    ptol = np.linalg.norm(pre(b)) * min(1., tol / bnorm)
    r = b - mv(x) if x.any() else b.copy()
    if np.linalg.norm(r) < tol:
        return x, 0
    for cycle in range(maxiter):
        z = pre(r)
        beta = np.linalg.norm(z)
        if beta == 0:
            return x, maxiter
        Q[:, 0] = z / beta
        rhs[0] = beta
        for j in range(restart):
            v = pre(mv(Q[:, j])).copy()
            before = np.linalg.norm(v)
            for i in range(j + 1):
                H[i, j] = np.vdot(Q[:, i], v)
                v -= H[i, j] * Q[:, i]
            h = np.linalg.norm(v)
            breakdown = h <= eps * before
            H[j + 1, j] = 0. if breakdown else h
            if not breakdown:
                Q[:, j + 1] = v / h
            small = H[:j + 2, :j + 1]
            goal = rhs[:j + 2]
            y = np.linalg.lstsq(small, goal, rcond=None)[0]
            residual = np.linalg.norm(goal - small @ y)
            inner += 1
            if callback_type in ("legacy", "pr_norm"):
                callback(residual / bnorm)
            if breakdown or residual <= ptol or (callback_type == "legacy" and inner == maxiter):
                break
        x += Q[:, :j + 1] @ y
        r = b - mv(x)
        if callback_type == "x":
            callback(x)
        if np.linalg.norm(r) <= tol:
            return x, 0
        if breakdown or (callback_type == "legacy" and inner == maxiter):
            break
        ptol = residual * min(1., tol / np.linalg.norm(r))
    return x, maxiter


def minres(A, b, x0=None, *, rtol=1e-5, shift=0., maxiter=None, M=None, callback=None,
           show=False, check=False):
    """MINRES for real symmetric (A - shift I) x = b, including indefinite A."""
    # Paige and Saunders: preconditioned Lanczos and an incremental QR
    # factorization of its tridiagonal projection by plane rotations.
    if show or check:
        _unsupported("MINRES diagnostics")
    mv, b, x, pre, _ = _system(A, b, x0, M, rtol, 0., "minres")
    if np.iscomplexobj(b):
        _unsupported("complex MINRES")
    if not b.any():
        return b, 0
    if maxiter is None:
        maxiter = 5 * b.size
    eps = np.finfo(b.dtype).eps
    # SciPy forms the initial residual with A, then shifts the Lanczos products.
    r = b - mv(x) if x.any() else b.copy()
    z = pre(r)
    product = np.dot(r, z)
    if product < 0:
        raise ValueError("indefinite preconditioner")
    if product == 0:
        return x, 0
    beta = phibar = np.sqrt(product)
    dbar = epsln = sn = norm2 = 0.
    cs = -1.
    w = w2 = np.zeros_like(b)
    for i in range(maxiter):
        v = z / beta
        y = mv(v) - shift * v
        if i:
            y -= (beta / prev) * last
        alpha = np.dot(v, y)
        last, r = r, y - (alpha / beta) * r
        z = pre(r)
        product = np.dot(r, z)
        if product < 0:
            raise ValueError("non-symmetric matrix")
        prev, beta = beta, np.sqrt(product)
        norm2 += alpha ** 2 + prev ** 2 + beta ** 2
        oldeps = epsln
        delta = cs * dbar + sn * alpha
        gbar = sn * dbar - cs * alpha
        epsln, dbar = sn * beta, -cs * beta
        gamma = max(np.hypot(gbar, beta), eps)
        cs, sn = gbar / gamma, beta / gamma
        phi, phibar = cs * phibar, sn * phibar
        w2, w = w, (v - oldeps * w2 - delta * w) / gamma
        x += phi * w
        if callback is not None:
            callback(x)
        anorm = np.sqrt(norm2)
        if (beta <= eps * anorm or abs(phibar) <= rtol * anorm * np.linalg.norm(x)
                or np.hypot(gbar, dbar) <= rtol * anorm):
            return x, 0
    return x, maxiter


def _action(a, b, exponential=False):
    # (linalg._solve and not solve: SciPy's sparse functions don't warn of a condition number)
    # Real block representation of a complex-linear map. Both inversion
    # and the exponential commute with this embedding.
    if not (np.iscomplexobj(a) or np.iscomplexobj(b)):
        return linalg.expm(a) @ b if exponential else linalg._solve(a, b)
    n = a.shape[0]
    _admit_work(16 * (16 * n * n + 4 * b.size), "complex linear system")
    block = np.vstack((np.hstack((a.real, -a.imag)), np.hstack((a.imag, a.real))))
    rhs = np.concatenate((b.real, b.imag))
    y = linalg.expm(block) @ rhs if exponential else linalg._solve(block, rhs)
    return y[:n] + 1j * y[n:]


def inv(A):
    """Return a sparse inverse, converting non-compressed inputs to CSC."""
    if not hasattr(A, "toarray"):
        raise TypeError("Input must be a sparse arrays")
    if A.shape[0] != A.shape[1]:
        raise ValueError(f"matrix must be square (has shape {A.shape})")
    a = _dense(A)
    try:
        result = _action(a, np.eye(a.shape[0], dtype=a.dtype)) if np.iscomplexobj(a) else linalg._silent_inv(a)
    except np.linalg.LinAlgError:
        raise RuntimeError("Factor is exactly singular")
    try:
        return type(A)(result) if A.format in ("csr", "csc") else csc_array(result)
    except (TypeError, ValueError):
        _unsupported("reconstructing this sparse format")


def norm(x, ord=None, axis=None):
    """Matrix or vector norm of a sparse array."""
    if not hasattr(x, "toarray"):
        raise TypeError("input is not sparse. use numpy.linalg.norm")
    if x.ndim == 1:
        if axis is None and ord in (None, "fro", "f"):
            a = x.tocsr()
            a.sum_duplicates()
            return np.linalg.norm(a.data)
        if axis is not None and axis not in (0, -1, (0,), (-1,)):
            axes = axis if isinstance(axis, tuple) else (axis,)
            raise ValueError(f"Invalid axis {axes} for an array with shape {x.shape}")
        if isinstance(ord, str):
            raise ValueError("Invalid norm order for vectors.")
        if ord == 0:
            if x.format in ("coo", "dok"):
                raise IndexError("tuple index out of range")
            return x.count_nonzero()
        return np.linalg.norm(_dense(x), ord=ord, keepdims=True)
    a = _dense(x)
    if axis is None or isinstance(axis, tuple) and len(axis) == 2:
        if ord == -2:
            _unsupported("smallest singular value norm")
        if ord not in (None, "fro", "f", 1, -1, 2, np.inf, -np.inf):
            raise ValueError("Invalid norm order for matrices.")
    elif ord == 0:
        return np.count_nonzero(a, axis=axis).astype(np.int32)
    return np.linalg.norm(a, ord=ord, axis=axis)


def _krylov(A, B, times):
    """e^(tA) B at the times by the kernel (lib/_packs/dynamics_exponential.py), or None: for the matrix exponential."""
    n = A.shape[0]
    if np.iscomplexobj(times) or n * (2 if "c" in (A.dtype.kind, B.dtype.kind) else 1) < 200:
        return None  # (the kernel would take longer to load than it saves)
    try:
        from _packs.dynamics_exponential import multiply
        out = multiply(A, B.reshape(n, -1), np.asarray(times, dtype=float))
    except (ImportError, RuntimeError):
        # (no connection: the matrix exponential still does what it can)
        if n > 2000:
            raise
        return None
    if out is None:
        return None
    dtype = np.result_type(A.dtype, B.dtype)
    return out.reshape(len(times), *B.shape).astype(dtype if dtype.kind in "fc" else float, copy=False)


def expm_multiply(A, B, start=None, stop=None, num=None, endpoint=None, traceA=None):
    """Apply the matrix exponential at one time or a linspace of times."""
    if len(A.shape) != 2 or A.shape[0] != A.shape[1]:
        raise ValueError("expected A to be like a square matrix")
    rhs = B if issparse(B) else None
    if rhs is not None and rhs.ndim == 1:
        raise ValueError("axis out of range for ndim")
    B = _dense(B) if rhs is not None else np.asarray(B)
    if A.shape[1] != B.shape[0]:
        raise ValueError(f"shapes of matrices A {A.shape} and B {B.shape} are incompatible")
    if B.ndim > 2:
        raise ValueError("expected B to be like a matrix or a vector")
    sparse = issparse(A)
    if rhs is not None and not sparse:
        a = _dense(A)
        # A nonzero trace-shifted dense operator mixes dense and sparse
        # terms in SciPy's convergence test.
        if a.size > 1 and not np.array_equal(a, np.eye(len(a)) * (np.trace(a) / len(a))):
            raise ValueError("The truth value of an array with more than one element is ambiguous. Use a.any() or a.all().")
    once = start is stop is num is endpoint is None
    if once:
        times = [1.0]
    else:
        if start is None or stop is None:
            _unsupported("incomplete time interval")
        if num is None:
            num = 50
        if num < 2:
            raise ValueError("at least two time points are required")
        times = np.linspace(start, stop, num, endpoint=True if endpoint is None else endpoint)
    result = _krylov(A, B, times) if sparse or type(A) is np.ndarray else None
    if result is None:
        if not once:
            _admit_work(32 * num * B.size, "matrix exponential products")
        a = _dense(A)
        result = [_action(a if once else t * a, B, True) for t in times]
    if not once:
        return np.stack(result) if type(result) is list else result
    if rhs is None:
        return result[0]
    if rhs.format in ("csr", "csc"):
        return type(rhs)(result[0])
    return (csr_matrix if rhs._matrix else csr_array)(result[0])
