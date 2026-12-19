"""Dense spectral selection for the scipy.sparse.linalg entry points.

Select on the transformed spectrum, return the original eigenpairs. With
shift s the scores use 1/(w-s), w/(w-s) or (w+s)/(w-s) for normal,
buckling or Cayley mode. LM/SM rank by magnitude, LA/SA by value, LR/SR
by real part, LI/SI by imaginary part (absolute for real operators). BE
takes k//2 from the low end and the remainder from the high end.

Real symmetric results with vectors, BE and shifted results are ascending.
For values alone LM and SM finish with the largest and smallest magnitude
respectively, LA and SA with the largest and smallest algebraic value.
For eigs with a real operator and an explicit start, preserve the full
Arnoldi projection's extraction order when available. Otherwise use
wanted-first order with vectors, wanted-last without, keeping real
conjugate pairs together. Arnoldi extraction order, signs, bases of
repeated eigenspaces and final rounding can depend on the starting vector.
"""

import math
import numpy as np
from scipy import linalg
from _numpy import _admit_work
from ._operator import _dense, _unsupported, LinearOperator


class ArpackError(RuntimeError):
    """An invalid or failed Arnoldi iteration."""

    def __init__(self, info, message=None):
        if message is None:
            message = {-9: "Starting vector is zero.",
                       -13: "NEV and WHICH = 'BE' are incompatible. "}.get(info, "Unknown error")
        super().__init__(f"ARPACK error {info}: {message}")


class ArpackNoConvergence(ArpackError):
    """An iteration limit was reached. Converged eigenpairs are attached."""

    def __init__(self, msg, eigenvalues, eigenvectors):
        super().__init__(-1, msg)
        self.eigenvalues = eigenvalues
        self.eigenvectors = eigenvectors


def _transform(w, sigma, mode):
    if sigma is None:
        return w
    if mode == "buckling":
        return w / (w - sigma)
    if mode == "cayley":
        return (w + sigma) / (w - sigma)
    return 1. / (w - sigma)


def _singular_shift(A):
    if hasattr(A, "toarray"):
        raise RuntimeError("Factor is exactly singular")
    if isinstance(A, LinearOperator):
        _unsupported("singular shift on a LinearOperator")
    raise ValueError("array must not contain infs or NaNs")


def _original(z, sigma, mode):
    if sigma is None:
        return z
    if mode == "normal":
        return sigma + 1. / z
    if mode == "buckling":
        return sigma * z / (z - 1.)
    return sigma * (z + 1.) / (z - 1.)


def _rank(z, k, which, real):
    if which == "BE":
        order = np.argsort(z)
        return np.concatenate((order[:k // 2], order[-(k - k // 2):]))
    if which[1] == "M":
        key = abs(z)
    elif which[1] == "I":
        key = abs(z.imag) if real else z.imag
    else:
        key = z.real
    order = np.argsort(-key if which[0] == "L" else key, kind="stable")
    if k < len(z):
        i, j = order[k - 1], order[k]
        if key[i] == key[j] and z[i] != z[j]:
            if real and z[i] == np.conj(z[j]):
                # Cutting a conjugate pair: take the last (first) member
                # of the pair in a largest (smallest) query.
                if (z[i].imag > 0) == (which[0] == "L"):
                    order[k - 1] = j
            else:
                _unsupported("a tie across the eigenvalue selection boundary")
    return order[:k]


def _real_schur_order(H, w):
    """Reproduce the extraction order, without changing the computed roots.

    Francis double-shift QR on the real Arnoldi Hessenberg matrix. Use
    the nearer trailing root twice for real shifts (as in LAPACK's
    DLAHQR). The dense eigensolver's two distinct shifts can deflate
    roots in a different order. Use the diagonal only as a permutation
    and only when the real spectra agree.
    """
    scale = np.max(abs(H))
    if scale == 0 or w.imag.any():
        return None
    # Power-of-two scaling keeps products in range without rounding H.
    scale = math.ldexp(1., math.frexp(float(scale))[1] - 1)
    T = np.triu(H / scale, -1)
    end = len(T)
    eps = np.finfo(T.dtype).eps
    steps = 0
    while end > 1:
        start = end - 1
        while start > 0:
            gap = abs(T[start, start - 1])
            if gap <= eps * (abs(T[start, start]) + abs(T[start - 1, start - 1])):
                break
            start -= 1
        m = end - start
        if m == 1:
            end -= 1
            continue
        R = T[start:end, start:end]
        a, b = R[-2, -2], R[-2, -1]
        c, d = R[-1, -2], R[-1, -1]
        p = (a - d) / 2
        disc = p * p + b * c
        if m == 2:
            if disc < 0:
                return None
            delta = p + np.copysign(np.sqrt(disc), p)
            R[0, 0] = d + delta
            R[1, 1] = d - b * c / delta if delta != 0 else d
            end -= 2
            continue
        steps += 1
        if steps > 30 * len(T):  # QR failed to settle within its iteration budget
            return None
        if disc >= 0:
            mu = d + p - np.copysign(np.sqrt(disc), p)
            tr, det = 2 * mu, mu * mu
        else:
            tr, det = a + d, a * d - b * c
        # First column of the shift polynomial, then chase the bulge.
        v = R[:3, :2] @ R[:2, 0] - tr * R[:3, 0]
        v[0] += det
        for j in range(m - 1):
            stop = min(m, j + 3)
            if j:
                v = R[j:stop, j - 1].copy()
            v[0] += np.copysign(np.linalg.norm(v), v[0])
            norm = np.linalg.norm(v)
            if norm == 0:
                return None
            v = v / norm
            left = R[j:stop, max(0, j - 1):]
            left[:] = left - 2 * np.outer(v, v @ left)
            right = R[:min(m, stop + 1), j:stop]
            right[:] = right - 2 * np.outer(right @ v, v)
    roots = np.diag(T)
    order = np.argsort(w.real)
    if np.allclose(w.real[order] / scale, np.sort(roots)):
        return order[np.argsort(np.argsort(roots))]
    return None


def _iterate(A, k, which, ncv, limit, tol, v0, symmetric, rng, sigma, mode):
    """Compute Ritz pairs for a specified subspace, start or short iteration budget.

    Thick restart (Wu & Simon): retain the wanted Ritz vectors and expand
    with the residual. Two orthogonalization passes keep the basis close
    to orthonormal. Test the last component of each projected eigenvector
    against the relative Ritz bound. This estimates ARPACK convergence,
    not its exact restart history.
    """
    n = A.shape[0]
    if v0 is None:
        generator = rng if hasattr(rng, "uniform") else np.random.default_rng(rng)
        v0 = generator.uniform(-1., 1., n)
    eps = np.finfo(A.real.dtype).eps / 2
    threshold = tol if tol > 0 else eps
    Q = np.empty((n, ncv), dtype=A.dtype)
    # Start in the range of the operator.
    r = A @ np.asarray(v0).reshape(n)
    keep = 0
    for it in range(limit + 1):
        for j in range(keep, ncv):
            norm = np.linalg.norm(r)
            if norm == 0:
                return  # invariant subspace: finish with the dense solve
            Q[:, j] = r / norm
            r = A @ Q[:, j]
            before = np.linalg.norm(r)
            basis = Q[:, :j + 1]
            for _ in range(2):
                r = r - basis @ (basis.conj().T @ r)
            # A multiple of the identity, for example, cannot generate
            # another direction. Avoid normalizing pure roundoff.
            if j + 1 < n and np.linalg.norm(r) <= eps * before:
                return
        H = Q.conj().T @ (A @ Q)
        w, v = linalg.eigh(H) if symmetric else linalg.eig(H)
        if ncv == n:
            # A full basis gives a similarity transform. Extraction of
            # right eigenvectors retains the projected Schur order.
            order = _real_schur_order(H, w)
            if order is not None:
                w, v = w[order], v[:, order]
            return w, Q @ v
        idx = _rank(w, k, which, not np.iscomplexobj(A))
        bounds = np.linalg.norm(r) * abs(v[-1, idx])
        good = bounds <= threshold * np.maximum(abs(w[idx]), eps ** (2. / 3))
        count = int(np.sum(good))
        if count == k:
            return w[idx], Q @ v[:, idx]
        if it == limit:
            inds = idx[good]
            values = _original(w[inds], sigma, mode)
            if symmetric:
                order = np.argsort(values)
                values, inds = values[order], inds[order]
            vec = Q @ v[:, inds]
            if not count and not np.iscomplexobj(A):
                values, vec = values.real, vec.real
            raise ArpackNoConvergence(
                f"No convergence ({limit + 1} iterations, {count}/{k} eigenvectors converged)",
                values, vec)
        # Use part of the shift space to carry additional directions
        # once some Ritz pairs have converged (adaptive thick restart).
        keep = k + min(count, (ncv - k) // 2)
        if keep != k:
            idx = _rank(w, keep, which, not np.iscomplexobj(A))
        wanted = Q @ v[:, idx]
        if np.iscomplexobj(wanted) and not np.iscomplexobj(A):
            if np.any(wanted.imag):
                _unsupported("short Arnoldi restarts with complex Ritz vectors")
            wanted = wanted.real
        Q[:, :keep] = wanted if symmetric else np.linalg.qr(wanted)[0]


def _eigen(A, k, M, sigma, which, v0, ncv, maxiter, tol, vectors, Minv, OPinv, mode, rng, hermitian):
    n = A.shape[0]
    if A.shape != (n, n):
        raise ValueError(f"expected square matrix (shape={A.shape})")
    if M is not None and M.shape != A.shape:
        raise ValueError(f"wrong M dimensions {M.shape}, should be {A.shape}")
    real = np.dtype(A.dtype).kind != "c"
    symmetric = hermitian and real
    if hermitian and not real:
        if mode != "normal":
            raise ValueError(f"mode={mode} cannot be used with complex matrix A")
        if which == "BE":
            raise ValueError("which='BE' cannot be used with complex matrix A")
        which = {"LA": "LR", "SA": "SR"}.get(which, which)
    if k <= 0:
        raise ValueError("k must be greater than 0." if symmetric else f"k={k} must be greater than 0.")
    if M is not None or OPinv is not None or Minv is not None:
        if Minv is not None and M is None:
            raise ValueError("Minv should not be specified with M = None.")
        if OPinv is not None and sigma is None:
            raise ValueError("OPinv should not be specified with sigma = None.")
        _unsupported("generalized or user-inverted eigenproblems")
    if k >= (n if symmetric else n - 1):
        if isinstance(A, LinearOperator) or hasattr(A, "toarray"):
            kind = "LinearOperator" if isinstance(A, LinearOperator) else "sparse"
            routine, bound = ("eigh", "N") if symmetric else ("eig", "N - 1")
            msg = f"Cannot use scipy.linalg.{routine} for {kind} A with k >= {bound}."
            if kind == "sparse":
                msg += f" Use scipy.linalg.{routine}(A.toarray()) or reduce k."
            raise TypeError(msg)
        if symmetric:
            return linalg.eigh(A, eigvals_only=not vectors)
        w, v = linalg.eig(A)
        if hermitian:
            w = w.real
        return (w, v) if vectors else w
    if symmetric:
        if which not in ("LM", "SM", "LA", "SA", "BE"):
            raise ValueError("which must be one of LM SM LA SA BE")
        if which == "BE" and k == 1:
            raise ArpackError(-13)
    elif which not in ("LM", "SM", "LR", "SR", "LI", "SI"):
        raise ValueError("Parameter which must be one of LM SM LR SR LI SI")
    if sigma is not None:
        if mode not in ("normal", "buckling", "cayley"):
            raise ValueError(f"unrecognized mode '{mode}'")
        if mode != "normal" and sigma == 0:
            _unsupported("degenerate shift transformation")
        if real and np.iscomplexobj(sigma):
            _unsupported("complex shift for real A")
    if maxiter is None:
        maxiter = n * 10
    if maxiter <= 0:
        raise ValueError(f"maxiter must be positive, maxiter={maxiter}")
    explicit_space = ncv is not None
    ncv = min(n, max(2 * k + 1, 20) if ncv is None else ncv)
    if ncv <= (k if symmetric else k + 1):
        bound = "k" if symmetric else "k+1"
        raise ValueError(f"ncv must be {bound}<ncv<=n, ncv={ncv}")
    if v0 is not None:
        v0 = np.asarray(v0)
        if v0.size != n:
            raise ValueError(f"could not broadcast input array from shape ({n},) into shape {v0.shape}")
        if not v0.any():
            raise ArpackError(-9)
    _admit_work(16 * (4 * n * n + 3 * n * ncv), "dense eigenproblem")
    a = _dense(A)
    if a.dtype.kind not in "fc":
        a = a.astype(float)
    if hermitian and not np.allclose(a, a.conj().T):
        _unsupported("eigsh on a non-Hermitian matrix")
    if sigma is None and (not a.any() or v0 is not None and not (a @ v0.reshape(n)).any()):
        raise ArpackError(-9)
    ritz = None
    full = (not hermitian and real and vectors and k > 1 and v0 is not None
            and ncv == n and sigma is None)
    # A full basis needs no restart. Otherwise use Ritz convergence for
    # short budgets and for real symmetric queries with a chosen start
    # or space. Ordinary requests can select directly on the spectrum.
    prescribed = explicit_space or v0 is not None or rng is not None
    if full or ncv < n and (maxiter < n or symmetric and prescribed):
        if not real:
            _unsupported("short complex Arnoldi restarts")
        op = a
        if sigma is not None:
            try:
                op = linalg.inv(a - sigma * np.eye(n))
            except np.linalg.LinAlgError:
                _singular_shift(A)
            if mode != "normal":
                op = (a if mode == "buckling" else a + sigma * np.eye(n)) @ op
        ritz = _iterate(op, k, which, ncv, int(maxiter), tol, v0, symmetric, rng, sigma, mode)
    if ritz is not None:
        z, v = ritz
        w = _original(z, sigma, mode)
    else:
        w, v = linalg.eigh(a) if symmetric else linalg.eig(a)
    if hermitian and not real:
        w = w.real
    if sigma is not None and np.any(w == sigma):
        _singular_shift(A)
    z = _transform(w, sigma, mode)
    idx = _rank(z, k, which, real)
    if symmetric:
        if vectors or sigma is not None or which == "BE":
            idx = idx[np.argsort(w[idx])]
        else:
            idx = idx[::-1]
    elif full and ritz is not None:
        idx = np.sort(idx)
    elif not vectors:
        # Reverse groups, preserving the positive-imaginary member first.
        idx = idx[::-1].copy()
        if real:
            for i in range(k - 1):
                if w[idx[i]].imag < 0 and w[idx[i]] == np.conj(w[idx[i + 1]]):
                    idx[i], idx[i + 1] = idx[i + 1], idx[i]
    if not hermitian:
        v = v.astype(w.dtype)
    return (w[idx], v[:, idx]) if vectors else w[idx]


def eigsh(A, k=6, M=None, sigma=None, which="LM", v0=None, ncv=None, maxiter=None, tol=0,
          return_eigenvectors=True, Minv=None, OPinv=None, mode="normal", rng=None):
    """Selected eigenvalues and optional eigenvectors of a Hermitian matrix."""
    return _eigen(A, k, M, sigma, which, v0, ncv, maxiter, tol, return_eigenvectors,
                  Minv, OPinv, mode, rng, True)


def eigs(A, k=6, M=None, sigma=None, which="LM", v0=None, ncv=None, maxiter=None, tol=0,
         return_eigenvectors=True, Minv=None, OPinv=None, OPpart=None, rng=None):
    """Selected eigenvalues and optional right eigenvectors of a square matrix."""
    if OPpart is not None:
        if sigma is None:
            raise ValueError("OPpart should not be specified with sigma = None or complex A")
        _unsupported("OPpart")
    return _eigen(A, k, M, sigma, which, v0, ncv, maxiter, tol, return_eigenvectors,
                  Minv, OPinv, "normal", rng, False)


def svds(A, k=6, ncv=None, tol=0, which="LM", v0=None, maxiter=None, return_singular_vectors=True,
         solver="arpack", rng=None, options=None, *, random_state=None):
    """Largest or smallest k singular values (ascending) and optional singular vectors."""
    if solver not in ("arpack", "lobpcg", "propack"):
        raise ValueError("solver must be one of {'arpack', 'lobpcg', 'propack'}.")
    if solver != "arpack" or options:
        _unsupported("svds solver or options")
    m, n = A.shape
    size = min(m, n)
    if int(k) != k or not 0 < k < size:
        raise ValueError("`k` must be an integer satisfying `0 < k < min(A.shape)`.")
    k = int(k)
    if ncv is not None and (int(ncv) != ncv or not k < ncv < size):
        raise ValueError("`ncv` must be an integer satisfying `k < ncv < min(A.shape)`.")
    if tol < 0 or not np.isfinite(tol):
        raise ValueError("`tol` must be a non-negative floating point value.")
    which = which.upper()
    if which not in ("LM", "SM"):
        raise ValueError("`which` must be in {'SM', 'LM'}.")
    if v0 is not None:
        if np.shape(v0) != (size,):
            raise ValueError(f"`v0` must have shape ({size},).")
        if not np.any(v0):
            raise ArpackError(-9)
    if maxiter is not None and (int(maxiter) != maxiter or maxiter <= 0):
        raise ValueError("`maxiter` must be a positive integer.")
    if return_singular_vectors not in (True, False, "u", "vh"):
        raise ValueError("`return_singular_vectors` must be in {False, True, 'u', 'vh'}.")
    _admit_work(16 * 5 * m * n, "dense singular value decomposition")
    a = _dense(A)
    if np.iscomplexobj(a):
        _unsupported("complex svds")
    if not a.any():
        raise ArpackError(-9)
    if (maxiter is not None and maxiter < size) or ncv is not None:
        gram = a.conj().T @ a if m >= n else a @ a.conj().T
        eigsh(gram, k, which=which, ncv=ncv, maxiter=maxiter, tol=tol ** 2, v0=v0, rng=rng)
    u, s, vh = linalg.svd(a, full_matrices=False)
    idx = np.arange(k - 1, -1, -1) if which == "LM" else np.arange(size - 1, size - k - 1, -1)
    if not return_singular_vectors:
        return s[idx]
    return (None if return_singular_vectors == "vh" else u[:, idx], s[idx],
            None if return_singular_vectors == "u" else vh[idx])
