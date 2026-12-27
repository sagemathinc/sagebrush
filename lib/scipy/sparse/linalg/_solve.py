"""Iterative solvers apply the operator directly. Direct operations densify."""

from math import inf, isqrt, ldexp
from operator import add, mul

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


def _times_power(m, e):
    """m 2^e, e whole and within +-1100 (in two factors: a power of 2 alone can be too large for a float)"""
    half = np.floor(e / 2)
    return m * 2.0 ** half * 2.0 ** (e - half)


def _parts(x):
    """(m, e) with x = m 2^e exactly, 1 <= |m| < 2 or a little beside it, both float64; e is -inf for a 0"""
    none = x == 0
    e = np.floor(np.log2(np.abs(np.where(none, 1.0, x))))
    return _times_power(x, -e), np.where(none, -np.inf, e)


def _exponential_times(a, b, y, expm):
    """e^a b for a finite real a, where the plain product y = expm(a) @ b isn't finite though e^a b may be: e^a can be too
    large for a float where b is small or doesn't reach the large entries.  An entry that is itself too large is an infinity
    of its sign.  And what `_spread` says, over the entry where that is an infinity.
    None if they can't be computed (e^(a/4096) is too large too, or e^(a/64) in an order beyond 200)."""
    n, wide = a.shape[0], b.reshape(b.shape[0], -1)
    # what b's entries don't reach through a stays 0, however large e^a is there
    reached = (wide != 0).any(axis=1)
    new = reached
    while new.any():
        new = (a[:, new] != 0).any(axis=1) & ~reached
        reached = reached | new
    at = np.nonzero(reached)[0]
    if not at.size:
        return np.zeros_like(y), np.zeros(y.shape)
    a, wide = a[np.ix_(at, at)].astype(np.float64), wide[at].astype(np.float64)
    # e^(a/s), s times, each number m 2^e with an e of its own (e^a is known to be too large where nothing was left out)
    for s in (2 ** i for i in range(at.size == n, 13 if n <= 200 else 7)):
        with np.errstate(all="ignore"):
            power = expm(a / s)
        if np.isfinite(power).all():
            break
    else:
        return None

    def times(power, b):
        (pm, pe), (m, e) = _parts(power), _parts(b)
        for _ in range(s):
            columns = []
            for j in range(m.shape[1]):
                f = pe + e[:, j]
                top = f.max(axis=1)
                top[top == -np.inf] = 0
                # (what is 2^-1000 of the largest term is nothing)
                total, more = _parts((pm * m[:, j] * 2.0 ** np.maximum(f - top[:, None], -1000)).sum(axis=1))
                columns.append((total, top + more))
            m, e = (np.stack(c, axis=1) for c in zip(*columns))
        return m, e
    (m, e), (wm, we) = times(power, wide), times(np.abs(power), (n + 10) * np.abs(wide) + np.abs(a) @ np.abs(wide))
    out, spread = np.zeros((n, m.shape[1])), np.zeros((n, m.shape[1]))
    with np.errstate(all="ignore"):
        out[at] = found = _times_power(m, np.clip(e, -1100, 1100))
        far = np.isinf(found)
        spread[at] = _times_power(np.where(far, wm / np.abs(m), wm), np.clip(np.where(far, we - e, we), -1100, 1100))
    return out.reshape(y.shape), spread.reshape(y.shape)


def _spread(x, E, b, expm):
    """what e^x b changes by, at most, where every product and sum in it and every entry of x changes by a part of itself, over
    that part: the moduli of the terms, and those of the derivative (the integral of e^((1 - s) x) dx e^(s x) b for s from 0 to
    1) at the ends and in the middle"""
    n, half, x, E, b = x.shape[0], x / 2, np.abs(x), np.abs(E), np.abs(b)
    y = E @ b
    spread = (n + 10) * y + np.fmax(x @ y, E @ (x @ b))
    if n <= 200:
        # (what grows at first and shrinks again leaves its rounding: e^(x/2) shows it)
        H = np.abs(expm(half))
        z = H @ b
        spread = np.fmax(spread, H @ ((n + 10) * z + x @ z))
        if n <= 12:
            # (so small that the exact way takes no time: beside the largest entry of all)
            spread = np.fmax(spread, H.max() ** 2 * b.max(axis=0) * (n + 10 + x.sum(axis=1).max()))
    return spread


class LostByRounding(ValueError):
    """e^a b can't be told from the rounding of its terms"""


def _exact_action(a, b, t):
    """e^(t a) b for finite real a, b and t taken as the exact numbers they are, each entry to its last places (0 where it is below
    all floats, an infinity where it is above them).  LostByRounding for an order beyond 100, unless a b is 0.  With whole numbers times a power of 2: Taylor's series for
    e^(t a / 2^k), squared k times, and a bound for its error, r in the largest sum of a row.  Where the bound isn't small beside every
    entry, once more with more places."""
    n, wide = a.shape[0], b.reshape(b.shape[0], -1)

    def whole(x):
        # (x as Python's integers times one power of 2)
        pairs = [v.as_integer_ratio() for v in np.asarray(x, dtype=np.float64).ravel().tolist()]
        down = max(d for _, d in pairs)
        return [p * (down // d) for p, d in pairs], 1 - down.bit_length()

    def product(X, Y):
        columns = list(zip(*Y))
        return [[sum(map(mul, row, c)) for c in columns] for row in X]

    A, ea = whole(a)
    (T,), et = whole(t)
    A, ea = [[v * T for v in A[i * n:i * n + n]] for i in range(n)], ea + et
    B, eb = whole(wide)
    B = [B[i * wide.shape[1]:(i + 1) * wide.shape[1]] for i in range(n)]
    still = [not any(c) for c in zip(*product(A, B))]
    if all(still):
        return b.astype(np.float64)
    if n > 100:
        raise LostByRounding("the terms of the matrix exponential's product with the vector cancel, and rounding has lost the result")
    most_b = [max(map(abs, c)) for c in zip(*B)]
    size = max(sum(map(abs, row)) for row in A)
    places = 128
    while places <= 1 << 20:
        # |X| <= 2^-m, whole numbers of units of 2^-q
        m = 4 + isqrt(places) // 2
        k = max(0, size.bit_length() + ea + m)
        q = places + 2 * k + 16
        shift = q + ea - k
        X = [[v << shift if shift >= 0 else v >> -shift for v in row] for row in A]
        E = [[(i == j) << q for j in range(n)] for i in range(n)]
        term, j = E, 0
        while any(any(row) for row in term) and j * m <= q:
            j += 1
            term = [[(v >> q) // j for v in row] for row in product(term, X)]
            E = [list(map(add, u, v)) for u, v in zip(E, term)]
        # (each term is off by at most 2 units an entry and a 16th of the last one's error, X by one, the rest is below the last term)
        r, e, norm = 8 * n * (j + 2), -q, 1 << q
        for _ in range(k):
            norm = max(sum(map(abs, row)) for row in E)
            if r > norm:
                break
            E = product(E, E)
            down = max(0, max(abs(v) for row in E for v in row).bit_length() - q)
            E = [[v >> down for v in row] for row in E]
            r, e = ((2 * norm * r + r * r) >> down) + n + 1, 2 * e + down
        if r > norm:
            # (nothing is left of the exponential)
            places *= 2
            continue
        Y, missing = product(E, B), 0
        nothing = -1080 - e - eb  # (2^nothing units are below the least float)
        for row in Y:
            for v, big, stays in zip(row, most_b, still):
                off = r * big
                if not stays and off << 58 > abs(v) and off.bit_length() > nothing:
                    missing = max(missing, off.bit_length() + 60 - v.bit_length() if abs(v) > 2 * off else places)
        if not missing:
            break
        places += max(missing, 64)
    else:
        raise LostByRounding("the terms of the matrix exponential's product with the vector cancel to more than %d digits" % (places * 0.3))

    def rounded(v):
        down = max(0, v.bit_length() - 64)
        try:
            return ldexp(v >> down, e + eb + down)
        except OverflowError:
            return inf if v > 0 else -inf
    out = [[old if stays else rounded(v) for v, old, stays in zip(row, olds, still)] for row, olds in zip(Y, wide.tolist())]
    return np.array(out, dtype=np.float64).reshape(b.shape)


def _once(expm):
    """expm that gives a matrix it has had before at once: for the check, a time needs the exponential of its half, which
    is often another of the times.  (Up to 64 MB of them.)"""
    known, room = {}, [1 << 26]

    def of(x):
        key = (x.shape, x.dtype.char, x.tobytes())
        if key not in known:
            y = expm(x)
            room[0] -= 2 * y.nbytes
            if room[0] < 0:
                return y
            known[key] = y
        return known[key]
    return of


def _expm_times(a, b, t=1.0, expm=None):
    """e^(t a) b for real a and b by the matrix exponential, which is `expm`.  All in float64, whatever the types: only the
    result is rounded to the type of a and b, so the estimate of the error is that of the arithmetic.

    The exact way: up to order 25 where an entry may have lost more than 6 of its digits by cancellation; beyond, where
    the error may be above 1e-3 of the column's largest entry, for that way takes seconds there."""
    kind, expm = np.result_type(a, b), expm or linalg.expm
    a, b = a.astype(np.float64), b.astype(np.float64)
    x = a if t == 1 else t * a
    with np.errstate(all="ignore"):
        E = expm(x)
        y = E @ b
        if not (np.isfinite(x).all() and np.isfinite(b).all()):
            return y.astype(kind)
        if np.isfinite(y).all():
            spread = _spread(x, E, b, expm)
        else:
            y, spread = _exponential_times(x, b, y, expm) or (y, np.full(y.shape, np.inf))
        off, size = np.finfo(float).eps * spread, np.where(np.isfinite(y), np.abs(y), 1.0)
        good = off <= 1e-10 * size if len(a) <= 25 else off <= 1e-3 * np.max(size, axis=0)
        return (y if good.all() else _exact_action(a, b, t)).astype(kind)


def _action(a, b, exponential=False, t=1.0, expm=None):
    # (linalg._solve and not solve: SciPy's sparse functions don't warn of a condition number)
    # Real block representation of a complex-linear map. Both inversion
    # and the exponential commute with this embedding.
    if not (np.iscomplexobj(a) or np.iscomplexobj(b)):
        return _expm_times(a, b, t, expm) if exponential else linalg._solve(a, b)
    n = a.shape[0]
    _admit_work(16 * (16 * n * n + 4 * b.size), "complex linear system")
    block = np.vstack((np.hstack((a.real, -a.imag)), np.hstack((a.imag, a.real))))
    rhs = np.concatenate((b.real, b.imag))
    if not exponential:
        y = linalg._solve(block, rhs)
        return y[:n] + 1j * y[n:]
    y = _expm_times(block, rhs, t, expm)
    # (part by part: 1j times an infinity has a NaN)
    out = np.empty(y[:n].shape, np.result_type(y.dtype, np.complex64))
    out.real, out.imag = y[:n], y[n:]
    return out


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


def _doubles(a):
    # SciPy computes the norms of single precision reals in double.
    return a.astype(float) if np.can_cast(a.dtype, float) else a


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
        # (SciPy keeps the axis for the orders 1, 2 and inf only)
        return np.linalg.norm(_doubles(_dense(x)), ord=ord, keepdims=ord in (None, 1, 2, np.inf, -np.inf))
    a = _dense(x)
    if axis is None or isinstance(axis, tuple) and len(axis) == 2:
        if ord == -2:
            _unsupported("smallest singular value norm")
        if ord not in (None, "fro", "f", 1, -1, 2, np.inf, -np.inf):
            raise ValueError("Invalid norm order for matrices.")
        if ord not in (None, "fro", "f", 2):
            a = _doubles(a)
    elif ord == 0:
        return np.count_nonzero(a, axis=axis).astype(np.int32)
    else:
        a = _doubles(a)
    return np.linalg.norm(a, ord=ord, axis=axis)


def _krylov(A, B, times, dtype):
    """e^(tA) B at the times, of this type, by the kernel (lib/_packs/dynamics_exponential.py), or None: for the matrix exponential."""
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
    return out.reshape(len(times), *B.shape).astype(dtype, copy=False)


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
    # (one time: the type of A and B; an interval: at least float64)
    dtype = np.result_type(A.dtype if once and A.dtype.kind in "fc" else np.result_type(A.dtype, float), B.dtype)
    result = _krylov(A, B, times, dtype) if sparse or type(A) is np.ndarray else None
    if result is None:
        if not once:
            _admit_work(32 * num * B.size, "matrix exponential products")
        a = _dense(A)
        if not once or a.dtype.kind not in "fc":
            a = a.astype(np.result_type(a.dtype, float))
        if not once:
            B = B.astype(np.result_type(B.dtype, float))
        expm = _once(linalg.expm)
        result = [_action(t * a, B, True, 1.0, expm) if np.iscomplexobj(t) else _action(a, B, True, t, expm) for t in times]
    if not once:
        return np.stack(result) if type(result) is list else result
    if rhs is None:
        return result[0]
    if rhs.format in ("csr", "csc"):
        return type(rhs)(result[0])
    return (csr_matrix if rhs._matrix else csr_array)(result[0])
