"""Sparse eigenproblems and truncated SVD via implicitly restarted Krylov iterations."""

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


def _ritz_order(scores):
    # A final conjugate pair can straddle k. Reproduce the reflected
    # compare/exchange order of NumPy's short double sorts here, without
    # changing the stable column sorts used by NumPy's unique(axis=...).
    if scores.dtype != np.dtype(float) or np.isnan(scores).any():
        return np.argsort(scores)
    n = len(scores)
    _admit_work(64 * n, "Ritz score sort")
    idx = list(range(n))
    span = 2
    while span // 2 < n:
        step = span // 2
        while step:
            mask = span - 1 if step == span // 2 else step
            for i in range(n):
                j = i ^ mask
                if i < j < n and scores[idx[i]] > scores[idx[j]]:
                    idx[i], idx[j] = idx[j], idx[i]
            step //= 2
        span *= 2
    return np.asarray(idx, dtype=np.int64)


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


def _shifted_solver(a):
    """x -> a^-1 x from a's LU factors, in double precision. None if a is singular."""
    dtype = a.dtype
    if not np.isfinite(a).all():
        raise ValueError("array must not contain infs or NaNs")
    # (no refinement of the solutions: the rounding of the residual makes them worse for very stiff matrices)
    whole = dtype.kind == "c" and a.imag.any()
    if whole:  # (as a real system of twice the size, for which there is a fast factorization)
        _admit_work(16 * 4 * len(a) ** 2, "complex shift-invert factorization")
        a = np.block([[a.real, -a.imag], [a.imag, a.real]])
    import _nplinalg
    lu, perm, _sign, info, _blocked = _nplinalg.lu_factors(np.ascontiguousarray(a.real, dtype=np.float64), False, True)
    if info:
        return None

    def solve(x):
        n = len(x)
        if dtype.kind != "c":
            columns = x.reshape(-1, 1)
        elif whole:
            columns = np.concatenate((x.real, x.imag)).reshape(-1, 1)
        else:
            columns = np.column_stack((x.real, x.imag))
        y = _nplinalg.lu_solve(lu, perm, np.ascontiguousarray(columns, dtype=np.float64))
        if dtype.kind == "c":
            y = y[:n] + 1j * (y[n:] if whole else y[:, 1:])
        return y[:, 0].astype(dtype)

    return solve


def _wanted(w, k, sigma, which, mode, symmetric):
    """Which k of all the eigenvalues w of a symmetric matrix the iteration should find, the best first."""
    with np.errstate(all="ignore"):
        t = _transform(w, sigma, mode)
    order = np.argsort(t if which in ("LA", "SA", "LR", "SR", "BE") else abs(t), kind="stable")
    if which == "BE":
        order = np.concatenate([order[:k // 2], order[len(order) - (k - k // 2):]])
    else:
        order = order[::-1][:k] if which[0] == "L" else order[:k]
    return np.sort(order) if symmetric else order


class _Checked:
    """The iteration's answer for a shifted symmetric matrix, compared with all the eigenvalues.

    The iteration finds a repeated eigenvalue, or one whose vector the start is orthogonal to, by the luck of rounding
    only; and with a shift at an eigenvalue, rounding in the huge products spoils the others. If anything is wrong, the
    pairs are those of eigh. The iteration's own are better where the matrix has much larger eigenvalues elsewhere."""

    def __init__(self, a, k, sigma, which, mode, symmetric, dtype, complex_result):
        self.a, self.symmetric, self.dtype, self.mode = a.astype(np.float64), symmetric, dtype, mode
        self.complex_result = complex_result
        self.w, self.v = np.linalg.eigh(self.a)
        self.idx = _wanted(self.w, k, sigma, which, mode, symmetric)

    def right(self, w, v):
        exact = self.w[self.idx]
        size, eps = abs(self.a).max(), np.finfo(self.dtype).eps
        w = w.real.astype(np.float64)
        if len(w) != len(exact):
            return False
        # Each value within the rounding of eigh and its own, and nearer to the wanted eigenvalue than to any that isn't
        # wanted: the eigenvalues of a large matrix can be closer to each other than its size times eps.
        exact = np.sort(exact)
        others = np.delete(self.w, self.idx)
        gap = np.array([abs(others - x).min() for x in exact])
        allowed = np.minimum(100 * np.finfo(np.float64).eps * size + 5 * eps * abs(exact), gap / 2)
        if not (abs(np.sort(w) - exact) <= allowed).all():
            return False
        if v is None:
            return True
        parts = (v.real, v.imag) if v.dtype.kind == "c" else (v,)
        # (buckling's vectors have another length than 1)
        near = 1e3 * eps * size * max(abs(x).max() for x in parts)
        return bool(all(abs(self.a @ x - x * w).max() <= near for x in (x.astype(np.float64) for x in parts)))

    def pairs(self, vectors):
        w, v = self.w[self.idx], self.v[:, self.idx]
        if self.mode == "buckling":  # (v^T a v = 1)
            if not (w > 0).all():
                return None
            v = v / np.sqrt(w)
        w, v = w.astype(self.dtype), v.astype(self.dtype)
        if self.complex_result:
            kind = np.complex64 if self.dtype == np.float32 else np.complex128
            w, v = w if self.complex_result == "vectors" else w.astype(kind), v.astype(kind)
        return (w, v) if vectors else w if self.symmetric else w[::-1]


def _original(z, sigma, mode):
    if sigma is None:
        return z
    if mode == "normal":
        return sigma + 1. / z
    if mode == "buckling":
        return sigma * z / (z - 1.)
    return sigma * (z + 1.) / (z - 1.)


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
    limited = maxiter is not None
    if not limited:
        maxiter = n * 10
    if maxiter <= 0:
        raise ValueError(f"maxiter must be positive, maxiter={maxiter}")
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
    from ._arpack import iterate, _scores, _sort, _start_vector
    _admit_work(16 * (4 * n * ncv + 8 * ncv * ncv + 6 * n), "Arnoldi iteration")
    dtype = np.dtype(A.dtype)
    if dtype.kind not in "fc":
        dtype = np.dtype(float)
    # In single precision the projected problem of a nonsymmetric matrix is too inaccurate for its shifts, and an
    # inverse can be wrong in every digit. So these are iterated in double precision, to the accuracy of the single one.
    result, eps = dtype, np.finfo(dtype).eps
    if dtype == np.float32 and not symmetric:
        dtype = np.dtype(float)
    metric = check = None
    if sigma is None:
        if isinstance(A, LinearOperator):
            op = A.matvec if dtype == result else lambda x: A.matvec(x.astype(result))
        else:
            op = lambda x: A @ x
    else:
        _admit_work(16 * 5 * n * n, "shift-invert factorization")
        a = _dense(A).astype(dtype)
        diagonal = np.diag(a)
        if not (a - np.diag(diagonal)).any():
            if np.any(diagonal == sigma):
                _singular_shift(A)
            solve = lambda x: x / (diagonal - sigma)
        else:
            # The factors, not the inverse. Close to an eigenvalue the error of
            # a solution lies along its eigenvector and does no harm, but that
            # of an explicit inverse does not, and spoils the other eigenvalues.
            solve = _shifted_solver(a - sigma * np.eye(n, dtype=dtype))
            if solve is None:
                _singular_shift(A)
        if np.imag(sigma) == 0 and which not in ("LI", "SI") and not a.imag.any() and (symmetric or (a == a.T).all()):
            check = _Checked(a.real, k, np.real(sigma), which, mode, symmetric,
                             np.dtype(np.float32 if result.char in "fF" else np.float64),
                             None if symmetric else "vectors" if hermitian else "both")
        if mode == "buckling":
            metric = lambda x: a @ x
            op = lambda x: solve(a @ x)
        elif mode == "cayley":
            op = lambda x: solve(a @ x + sigma * x)
        else:
            op = solve

    if dtype != result:
        if v0 is None:
            rng = np.random.default_rng(rng)
            v0 = _start_vector(rng, n, dtype)
        # An eigenvector that the start is exactly orthogonal to (a graph's, by its symmetry) is found through the
        # rounding of single precision only: so the start gets an error of that size.
        v0 = np.asarray(v0, dtype=dtype).reshape(n)
        v0 = v0 + eps * abs(v0).max() * np.random.default_rng(0).uniform(-1., 1., n)
    try:
        Q, z, v, r, it, done = iterate(op, n, dtype, k, which, ncv, int(maxiter), tol, v0,
                                       symmetric, rng, vectors, eps, metric)
    except NotImplementedError:  # (a projected problem that rounding decides: no question for a symmetric matrix)
        found = check.pairs(vectors) if check else None
        if found is None:
            raise
        return found
    if dtype != result and not (done and len(z) >= k):
        # Without the noise of single precision some restarts go round in a circle: again, one product further on.
        Q, z, v, r, it, done = iterate(op, n, dtype, k, which, ncv, int(maxiter), tol, op(v0),
                                       symmetric, rng, vectors, eps, metric)
    # (a conjugate pair at the cut makes k+1 wanted: k of them alone are not enough, as in ARPACK)
    count = len(z)
    done = done and count >= k
    if check and not done and not limited:
        found = check.pairs(vectors)
        if found is not None:
            return found
    w = _original(z, sigma, mode)
    # SEUPD sorts transformed results back into algebraic order. NEUPD
    # with vectors retains Schur block order, without them it uses the
    # final AUPD ranking. Never split a real conjugate block in AUPD.
    if symmetric and (vectors or not done or sigma is not None or which == "BE"):
        idx = np.argsort(w)
    elif count > k:
        scores = _scores(_transform(w, sigma, mode), which, real)
        order = _ritz_order(scores if which[0] == "L" else -scores)
        idx = order[-k:][::-1] if which[0] == "L" else order[:k]
    elif not vectors and count == k and (symmetric or not real):
        idx = list(range(count))
        _sort(idx, _scores(z, which, real))
    else:
        idx = np.arange(count)
    w = w[idx]
    if count and (vectors or not done):
        # SEUPD applies the Q factor of the selected tridiagonal
        # eigenvectors. Purify shifted Ritz vectors with the residual.
        projected = v[:, idx]
        if symmetric:
            projected = np.linalg.qr(projected)[0]
        elif real and not z.imag.any():
            # NEUPD uses a QR basis for the ordered real Schur vectors.
            # Fix column signs without orthogonalizing the eigenvectors.
            triangular = np.linalg.qr(projected.real)[1]
            projected = projected * np.where(np.diag(triangular) < 0., -1., 1.)
        v = Q @ projected.astype(w.dtype)
        if sigma is not None:
            denominator = z[idx] - 1. if mode == "buckling" else z[idx]
            v += np.outer(r, projected[-1] / denominator)
    if dtype != result:
        w = w.astype(np.complex64)
        if count and (vectors or not done):
            v = v.astype(np.complex64)
    if not done:
        if not count:
            w, v = np.zeros(0), np.zeros((n, 0))
        raise ArpackNoConvergence(
            f"No convergence ({it} iterations, {count}/{k} eigenvectors converged)", w, v)
    if hermitian and not real:
        w = w.real
    if check and not check.right(w, v if vectors else None):
        found = check.pairs(vectors)
        if found is not None:
            return found
    return (w, v) if vectors else w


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


_unset = object()


def svds(A, k=6, ncv=None, tol=0, which="LM", v0=None, maxiter=None, return_singular_vectors=True,
         solver="arpack", rng=_unset, options=None, *, random_state=_unset):
    """Largest or smallest k singular values (ascending) and optional singular vectors."""
    if rng is not _unset and random_state is not _unset:
        raise TypeError("svds() got multiple values for argument now known as `rng`. "
                        "Specify one of `rng` or `random_state`.")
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
    from ._operator import aslinearoperator
    if np.dtype(A.dtype).kind == "c":
        _unsupported("complex svds")
    _admit_work(16 * (4 * (m+n) * k + size), "projected singular value decomposition")
    X = aslinearoperator(A)
    if m < n:
        X = X.H
    if v0 is None:
        if random_state is _unset:
            generator = np.random.default_rng(None if rng is _unset else rng)
        elif isinstance(random_state, (np.random.RandomState, np.random.Generator)):
            generator = random_state
        else:
            generator = np.random if random_state is None else np.random.RandomState(random_state)
        v0 = generator.standard_normal(size=size)
    gram = LinearOperator((size, size), matvec=lambda x: X.rmatvec(X.matvec(x)), dtype=X.dtype)
    _, basis = eigsh(gram, k, which=which, ncv=ncv, maxiter=maxiter, tol=tol**2, v0=v0)
    basis = np.linalg.qr(basis)[0]
    projected = X.matmat(basis)
    if not return_singular_vectors:
        return linalg.svd(projected, compute_uv=False)[::-1]
    u, s, vh = linalg.svd(projected, full_matrices=False)
    u, vh = u[:, ::-1], vh[::-1] @ basis.T
    if m < n:
        u, vh = vh.T, u.T
    return (None if return_singular_vectors == "vh" else u, s[::-1],
            None if return_singular_vectors == "u" else vh)
