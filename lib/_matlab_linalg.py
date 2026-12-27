"""MATLAB's matrix factorizations and what is computed from them, for
lib/_matlab.py: eig, svd, qr, lu, chol, det, pinv, null and cross.  Not
imported by MATLAB mode's start: the first call of one of them loads this
file (its own chunk, matlab-numeric, web/lib-chunks.mts).
"""

import math as _math

import numpy as np

import _matlab as _m
from _matlab import _bi, _box, _bs, _dims, _err, _farr, _finish, _isnumlike, _istext, _mat, _numel, _scalar, _text, _unmat, class_


@_bs("cross")
def cross_(a, b, dim=None, *extra):
    """cross(A, B[, dim]): the cross products of A's and B's 3-element vectors, along dim (by default the
    first dimension of size 3); two 3-element vectors in any orientation give a result shaped as A"""
    if extra:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    if dim is None and _m._isvec(a) and _m._isvec(b) and _numel(a) == 3 and _numel(b) == 3:
        A = _farr(a).reshape(-1)
        B = _farr(b).reshape(-1)
        r = np.array([A[1] * B[2] - A[2] * B[1], A[2] * B[0] - A[0] * B[2], A[0] * B[1] - A[1] * B[0]])
        return _box(r.reshape(_m._arr(a).shape))
    d = _dims(a)
    if d != _dims(b):
        raise _err("A and B must be same size.", "MATLAB:cross:InputSizeMismatch")
    if dim is not None:
        v = _farr(dim).reshape(-1) if _isnumlike(dim) else np.zeros(0)
        if v.size != 1 or v.dtype.kind == "c" or not (_math.isfinite(v[0]) and v[0] >= 1 and v[0] == _math.floor(v[0])):
            raise _err("Dimension argument must be a positive integer scalar within indexing range.", "MATLAB:getdimarg:invalidDim")
        k = int(v[0]) - 1
        if (d[k] if k < len(d) else 1) != 3:
            raise _err("A and B must be of length 3 in the dimension in which the cross product is taken.", "MATLAB:cross:InvalidDimAorBForCrossProd")
    else:
        k = next((i for i, s in enumerate(d) if s == 3), -1)
        if k < 0:
            raise _err("A and B must have at least one dimension of length 3.", "MATLAB:cross:InvalidDimAorB")
    # (in MATLAB's axis order, the cross product's axis first)
    A = np.moveaxis(np.transpose(_farr(a)), k, 0)
    B = np.moveaxis(np.transpose(_farr(b)), k, 0)
    r = np.array([A[1] * B[2] - A[2] * B[1], A[2] * B[0] - A[0] * B[2], A[0] * B[1] - A[1] * B[0]])
    return _box(_m._contig(np.transpose(np.moveaxis(r, 0, k))))


@_bs("pinv")
def pinv_(x, tol=None):
    """pinv as its page describes it: singular values at most tol count as 0, max(size(A))*eps(norm(A)) by default,
    in A's precision"""
    _m._need_float(x, "pinv")
    M = _mat(x)
    if tol is not None and (_numel(tol) != 1 or class_(tol) not in ("double", "single") or not _m.isreal_(tol)):
        raise _err("pinv: the tolerance must be a real scalar of class double or single.")
    # (real MATLAB: a NaN or Inf gives NaN throughout, of the transposed shape and M's precision; complex stays
    # complex, NaN + 0i)
    if not np.all(np.isfinite(M)):
        # (made single here when x is: _keep_single's conversion would drop the zero imaginary part)
        dt = M.dtype if class_(x) != "single" else np.complex64 if M.dtype.kind == "c" else np.float32
        P = np.full(M.shape[::-1], np.nan, dtype=dt)
        return _m._canon(_m._contig(P.T)) if P.dtype.kind == "c" else _unmat(P)
    if M.size == 0:
        return _unmat(np.linalg.pinv(M))
    k = _m._extreme(M, -459, 459)
    if k:
        M = _m._scale2(M, k)
    m, n = M.shape
    cplx = M.dtype.kind == "c"
    # (MATLAB's own order, (V.*s.')*U', in double: NumPy's pinv multiplies V*(s.*U'), which rounds differently)
    u, s, vh = np.linalg.svd(_m._realified(M) if cplx else np.linalg._float(M), full_matrices=False)
    cls = class_(x)
    # (the largest first; compared at A's own scale and in its class, as rank does)
    own = _m._scale2(s, -k) if k else s
    r = _m._svd_count(own[::2] if cplx else own, M.shape, cls, tol) * (2 if cplx else 1)
    sinv = np.zeros(s.shape)
    sinv[:r] = 1.0 / s[:r]
    P = np.matmul(np.swapaxes(vh, -1, -2) * sinv[..., None, :], np.swapaxes(u, -1, -2))
    if cplx:
        P = P[:n, :m] + 1j * P[n:, :m]
    return _unmat(_m._scale2(P, k) if k else P)


def _diag_product(d, sign):
    """sign times the product of the values d, in their order; where that leaves the range of normal doubles on the
    way, from the values' fractions and exponents apart, so that only the result itself can overflow or underflow"""
    cplx = d.dtype.kind == "c"
    r = complex(sign) if cplx else float(sign)
    out = False
    with np.errstate(all="ignore"):
        for v in d.tolist():
            r = r * v
            a = max(abs(r.real), abs(r.imag)) if cplx else abs(r)
            if not 1e-290 < a < 1e300:
                out = True
    if not out:
        return r
    if not np.all(np.isfinite(d)):
        return r
    r, e = complex(sign) if cplx else float(sign), 0
    for v in d.tolist():
        k = _math.frexp(max(abs(v.real), abs(v.imag)) if cplx else v)[1]
        if v == 0:
            return complex(0.0) if cplx else 0.0
        r = r * (complex(_m._ldexp(v.real, -k), _m._ldexp(v.imag, -k)) if cplx else _m._ldexp(v, -k))
        # (a fraction of 1/2 to 1 again, so any number of factors stays in range)
        q = _math.frexp(max(abs(r.real), abs(r.imag)) if cplx else r)[1]
        r = complex(_m._ldexp(r.real, -q), _m._ldexp(r.imag, -q)) if cplx else _m._ldexp(r, -q)
        e += k + q
    return complex(_m._ldexp(r.real, e), _m._ldexp(r.imag, e)) if cplx else _m._ldexp(r, e)


@_bs("det")
def det_(x):
    _m._need_float(x, "det")
    if type(x) is complex:
        return x
    M = _mat(x)
    _m._square(M)
    if M.size == 0:
        return 1.0
    diag, sign = _det_factors(M)
    if not np.all(np.isfinite(diag)) and np.all(np.isfinite(M)):
        # (the elimination overflowed: again with the columns of large values, and only those, times 2^-64, and 2^64 for
        # each in the product)
        k = np.where(np.max(np.abs(M), axis=0) > 2.0 ** 900, 2.0 ** -64, 1.0)
        diag, sign = _det_factors(M * k.reshape((1, -1)))
        diag = np.concatenate([diag, 1.0 / k])
    return _diag_product(diag, sign)


def _det_factors(M):
    """the diagonal of U in M's elimination with partial pivoting and the sign of the row exchanges; a zero diagonal
    when a pivot is 0, where the elimination stops"""
    n = M.shape[0]
    cplx = M.dtype.kind == "c"
    # (the engine's factors, this elimination's own: P's sign, then U's diagonal; 0 at the first zero pivot)
    f = None if cplx else _m._lu_engine(M, np.float64, stop=True, diag_only=True)
    if f is not None:
        diag, _perm, sign, info = f
        return (np.zeros(1), 1) if info else (diag, 1 if sign > 0 else -1)
    # (LU with partial pivoting, the multipliers by the pivot's reciprocal,
    # as LAPACK computes them: det(magic(3)) is -360 exactly; and, as dgetf2,
    # by division for a pivot below the smallest normal number, sfmin, whose
    # reciprocal overflows: det of a triangular A with a 1e-309 pivot is
    # 1e-309, not 0 * Inf = NaN)
    U = M.astype(np.complex128 if cplx else np.float64).copy()
    d = 1
    with np.errstate(over="ignore", invalid="ignore"):
        for j in range(n):
            p = j + int(np.argmax(np.abs(U[j:, j])))
            if U[p, j] == 0:
                return np.zeros(1, dtype=U.dtype), 1
            if p != j:
                U[[j, p], :] = U[[p, j], :]
                d = -d
            if j + 1 < n:
                if cplx and not 1e-150 < abs(U[j, j]) < 1e150:
                    # (the pivot's squared modulus would leave the double range: both scaled by the same power of two)
                    e = -_math.frexp(max(abs(U[j, j].real), abs(U[j, j].imag)))[1]
                    l = _m._scale2(U[j + 1:, j], e) / _m._scale2(U[j:j + 1, j], e)
                elif abs(U[j, j]) >= 2.2250738585072014e-308:
                    l = U[j + 1:, j] * (1.0 / U[j, j])
                else:
                    l = U[j + 1:, j] / U[j, j]
                U[j + 1:, j + 1:] = U[j + 1:, j + 1:] - l.reshape((-1, 1)) * U[j, j + 1:].reshape((1, -1))
    return np.array(np.diag(U)), d


@_bi("eig")
def eig_(nargout, x, *args):
    """eig as its documentation page describes it: e = eig(A), [V, D] and
    [V, D, W] (W's columns the left eigenvectors, W'*A = D*W'), eig(A, B)
    for A*V = B*V*D (and W'*A = D*W'*B), the balanceOption, the algorithm
    "chol" and the outputForm "vector" or "matrix".  Real matrices: the
    symmetric eigenproblem (tred2 and tql2, from JAMA) or the general one
    (LAPACK's dgeev), in Sagebrush's numpy; the general one balances A first,
    as the page's default "balance" does, and "nobalance" turns it off.  eig(A, B) with a
    symmetric A and a symmetric positive definite B is the page's "chol"
    algorithm: the symmetric problem of L^-1 A L^-T, B = L L', V B-normalized
    as the page says.  Otherwise, for lack of QZ, it is the eigenproblem of
    B \\ A.  W comes from the transposed problem, each vector matched to its
    eigenvalue; W = V for the real symmetric standard problem and on the
    Cholesky path.  Single inputs give single outputs, computed in double.

    A symmetric 2-by-2 A goes through _eig2. V and W from B \\ A are scaled
    as LAPACK's dggev documents its vectors (the page says only that their
    2-norms need not be 1): each column's largest abs(real) + abs(imag) is 1.

    Sagebrush's own choices: W for the standard nonsymmetric problem has
    columns of 2-norm 1, while the Cholesky path has W = V with
    V'*B*V = I; "chol" is refused unless A and B are symmetric and B is
    positive definite (chol(B) succeeds), rather than falling back to
    B \\ A when it was asked for; "qz" is refused; a singular B is
    refused, since its pencil may have infinite eigenvalues, which need QZ;
    a nonsingular but badly
    conditioned B is refused too, for accuracy, by Sagebrush's rule
    cond(B)*eps > 1e-8; complex matrices are refused, Sagebrush's numpy
    having no complex eigenvalue routines yet"""
    _m._need_float(x, "eig")
    A = _mat(x)
    _m._square(A)
    B, form, algo = None, None, None
    for a in args:
        if _istext(a):
            t = _text(a).lower()
            if t in ("vector", "matrix") and form is None:
                form = t
            elif t in ("balance", "nobalance") and B is None and algo is None:
                algo = t
            elif t in ("chol", "qz") and B is not None and algo is None:
                algo = t
            else:
                raise _err("eig: invalid option '%s'." % _text(a))
        elif _isnumlike(a) and B is None and algo is None and form is None:
            B = _mat(a)
            if B.shape != A.shape:
                raise _err("eig: A and B must be square matrices of the same size.")
        else:
            raise _err("eig: invalid input.")
    if nargout > 3:
        raise _err("Too many output arguments.")
    if B is None and nargout <= 1 and A.size and not np.all(np.isfinite(A)):
        # (NaN for each eigenvalue, the page's result for an Inf or NaN in the input since R2021b)
        w = np.full((A.shape[0], 1), np.nan)
        return _finish(_farr(_unmat(np.diag(w[:, 0]) if form == "matrix" else w)), "single" if class_(x) == "single" else "double")
    if A.dtype.kind == "c" or (B is not None and B.dtype.kind == "c"):
        raise _err("eig: complex matrices are not supported in Sagebrush.")
    if A.size and not np.all(np.isfinite(A)) or (B is not None and B.size and not np.all(np.isfinite(B))):
        raise _err("eig: the input must not contain Inf or NaN.")
    single = class_(x) == "single" or any(_isnumlike(a) and not _istext(a) and class_(a) == "single" for a in args)
    A = A.astype(float)
    n = A.shape[0]
    W = None
    # (squares of values must neither overflow nor underflow: A, and B, scaled by a power of two when the largest entry
    # is past LAPACK's bounds for it, 2^459 and 2^-459 (dgeev, dggev) or for a symmetric A 2^485 and 2^-485 (dsyev);
    # the eigenvalues are scaled back. B's power is even, for the vectors with V'*B*V = I)
    lim = 485 if B is None and np.array_equal(A, A.T) else 459
    ka = _m._extreme(A, -lim, lim)
    if ka:
        A = _m._scale2(A, ka)
    kb = 0
    if B is not None:
        B = B.astype(float)
        kb = _m._extreme(B, -459, 459)
        kb -= kb % 2
        if kb:
            B = _m._scale2(B, kb)
    if B is None:
        if np.array_equal(A, A.T):
            w, V = _eig2(A) if n == 2 else np.linalg.eigh(A)
            W = V
        else:
            w, V = np.linalg._eig(A, algo != "nobalance") if nargout > 1 else (np.linalg._eigvals(A, algo != "nobalance"), A)
    else:
        if algo == "qz":
            raise _err("eig: the QZ algorithm is not supported in Sagebrush.")
        L = None
        if np.array_equal(A, A.T) and np.array_equal(B, B.T):
            try:
                L = np.linalg._chol(B, False, False)
            except Exception:
                L = None
        if algo == "chol" and L is None:
            raise _err("eig: the \"chol\" algorithm needs a symmetric A and a symmetric positive definite B; "
                       "Sagebrush does not fall back to another algorithm when it is asked for.")
        if L is not None:
            Li = np.linalg.inv(L)
            C = Li @ A @ Li.T
            w, Y = np.linalg.eigh((C + C.T) / 2)
            V = _m._scale2(Li.T @ Y, kb // 2)
            W = V
        else:
            c = np.linalg.cond(B) if n else 1.0
            if n and not _math.isfinite(c):
                raise _err("eig: B is singular, so the pencil may have infinite eigenvalues, which need the QZ "
                           "algorithm; it is not supported in Sagebrush.")
            if n and c * _EPS_D > 1e-8:
                raise _err("eig: B is badly conditioned (cond(B)*eps > 1e-8, Sagebrush's limit for solving through "
                           "B \\ A), and the QZ algorithm it needs is not supported in Sagebrush.")
            w, V = np.linalg._eig(np.linalg.solve(B, A) if n else A)
    if np.iscomplexobj(w) and not np.any(np.imag(w)):
        w = np.real(w)
        V = np.real(V)
    if nargout == 3 and W is None:
        W = _left_vectors(A, B, w, algo != "nobalance")
    if B is not None and L is None and n and nargout > 1:
        V = _ggev_scaled(V)
        W = _ggev_scaled(W) if nargout == 3 else W
    if ka != kb:
        w = np.asarray(w)
        w = _m._scale2(w.real, kb - ka) + 1j * _m._scale2(w.imag, kb - ka) if w.dtype.kind == "c" else _m._scale2(w, kb - ka)
    def out1(a):
        r = _unmat(np.asarray(a))
        return _m._B["single"].f(1, r) if single else r
    if nargout <= 1:
        e = np.asarray(w).reshape((-1, 1))
        return out1(np.diag(np.asarray(w)) if form == "matrix" else e)
    D = np.asarray(w).reshape((-1, 1)) if form == "vector" else np.diag(np.asarray(w))
    out = [out1(V), out1(D)]
    if nargout == 3:
        out.append(out1(W))
    return out


_EPS_D = 2.220446049250313e-16


def _eig2(A):
    """eigenvalues (ascending) and orthonormal eigenvectors of a finite symmetric 2-by-2 A, by the formulas and with
    the signs of LAPACK's DLAEV2 as DSTEQR uses it (modified BSD: NOTICE.md). The iteration for larger
    matrices leaves rounding errors in eigenvalues that are whole numbers. The determinant here is exact until it
    is rounded once, which DLAEV2's own comment asks for: no cancellation in the smaller eigenvalue"""
    a, b, c = float(A[0, 0]), float(A[0, 1]), float(A[1, 1])
    if b == 0:
        return (np.array([a, c]), np.eye(2)) if a <= c else (np.array([c, a]), np.array([[0.0, 1.0], [1.0, 0.0]]))
    sm, df, tb = a + c, a - c, b + b
    # (hypot, not DLAEV2's big*sqrt(1 + (small/big)^2), whose three roundings miss a whole number: [48 84; 84 -47]'s
    # eigenvalues are -96 and 97)
    rt = _math.hypot(df, tb)
    if sm == 0:
        rt1, rt2 = 0.5 * rt, -0.5 * rt
    else:
        from fractions import Fraction
        rt1 = 0.5 * (sm - rt if sm < 0 else sm + rt)
        rt2 = float((Fraction(a) * Fraction(c) - Fraction(b) ** 2) / Fraction(rt1))
    # (the unit eigenvector (cs, sn) of rt1, the eigenvalue of larger magnitude)
    u = df + rt if df >= 0 else df - rt
    if abs(u) > abs(tb):
        t = -tb / u
        sn = 1.0 / _math.sqrt(1.0 + t * t)
        cs = t * sn
    else:
        t = -u / tb
        cs = 1.0 / _math.sqrt(1.0 + t * t)
        sn = t * cs
    if (sm >= 0) == (df >= 0):
        cs, sn = -sn, cs
    if rt1 > rt2:
        return np.array([rt2, rt1]), np.array([[-sn, cs], [cs, sn]])
    return np.array([rt1, rt2]), np.array([[cs, -sn], [sn, cs]])


def _ggev_scaled(V):
    """V with each column divided by its largest abs(real) + abs(imag), the scaling LAPACK's dggev documents for
    generalized eigenvectors"""
    V = np.asarray(V)
    return V / np.max(np.abs(V.real) + np.abs(V.imag), axis=0)


def _left_vectors(A, B, w, balance=True):
    """left eigenvectors: for each eigenvalue w(k), a vector u with
    u' A = w(k) u' B (B the identity when None), from the eigenvectors of
    the transposed problem A.' z = mu B.' z (u = conj(z)), each matched to
    the nearest unused mu, of 2-norm 1"""
    At = A.T if B is None else np.linalg.solve(B.T, A.T)
    mu, Z = np.linalg._eig(At, balance)
    mu, Z = np.asarray(mu), np.asarray(Z)
    used = [False] * len(mu)
    cols = []
    for lam in np.asarray(w):
        j = min((i for i in range(len(mu)) if not used[i]), key=lambda i: abs(mu[i] - lam))
        used[j] = True
        z = np.conj(Z[:, j])
        cols.append(z / np.linalg.norm(z) if np.linalg.norm(z) else z)
    U = np.array(cols).T
    if np.iscomplexobj(U) and not np.any(np.imag(U)):
        U = np.real(U)
    return U


def _svd_full(M):
    """U, s, V' of a finite M, U and V square. A real M with unequal sizes goes through a QR factorization
    first, as LAPACK's dgesvd does for a matrix with many more rows than columns (its paths 7 to 9; for a wide M
    through that of M', its paths 7t to 9t): M = Q*[R; 0] and R = Ur*S*V' give U = Q*blkdiag(Ur, I). So the columns
    of U past the n-th, which any basis of their space could be, are those of qr's Q. dgesvd takes this way from
    1.6 times as many rows as columns on; here it is taken for every such M"""
    m, n = M.shape
    if m == n or min(m, n) == 0 or M.dtype.kind == "c":
        return np.linalg.svd(M)
    if m < n:
        U, s, Vh = _svd_full(M.T)
        return Vh.T, s, U.T
    Q, R = np.linalg.qr(M, mode="complete")
    Ur, s, Vh = np.linalg.svd(R[:n, :])
    U = np.array(Q)
    U[:, :n] = Q[:, :n] @ Ur
    return U, s, Vh


def _turned(vs, k, n):
    """the columns k+1 to k+n of H1 H2 ..., Hj the reflection in the unit vector vs[j]"""
    E = np.zeros((vs[0].size, n), dtype=np.complex128)
    E[k:k + n] = np.eye(n)
    for v in reversed(vs):
        E = E - 2 * np.outer(v, np.conj(v) @ E)
    return E


def _beside(U, n):
    """n orthonormal columns orthogonal to the orthonormal columns of the complex U: reflections that take U's columns to
    the first unit vectors (times a phase) take the next unit vectors back to them (Golub and Van Loan, "Matrix
    Computations", 5.2)"""
    m, k = U.shape
    if not k:
        return np.eye(m)[:, :n].astype(np.complex128)
    R, vs = np.array(U), []
    for j in range(k):
        v = np.array(R[:, j])
        v[:j] = 0
        v[j] += (v[j] / abs(v[j]) if v[j] != 0 else 1.0) * _m._col_norms(v.reshape((-1, 1)))[0]
        v = v / _m._col_norms(v.reshape((-1, 1)))[0]
        vs.append(v)
        R = R - 2 * np.outer(v, np.conj(v) @ R)
    return _turned(vs, k, n)


def _svd_complex(M, econ):
    """U, s and V of the finite complex matrix M = U diag(s) V': one-sided Jacobi rotations (Hestenes, "Inversion of
    matrices by biorthogonalization and related results", J. SIAM 6, 1958), which make the columns of M V orthogonal, so
    that they are U's times s.  They start from a V that is nearly right, so few are left to do: the real matrix
    [Re M, -Im M; Im M, Re M] has each singular value twice, and [x; y] among its right singular vectors is M's x + i y
    (derived here); of the 2p such vectors of p equal singular values, p independent ones are taken"""
    if M.shape[0] < M.shape[1]:
        V, s, U = _svd_complex(np.conj(M.T), econ)
        return U, s, V
    m, n = M.shape
    e = _m._extreme(M, -459, 459)
    M = _m._scale2(M, e) if e else M
    _, s, vh = np.linalg.svd(_m._realified(M), full_matrices=False)
    Z = np.transpose(vh[:, :n] + 1j * vh[:, n:])
    V = np.zeros((n, n), dtype=np.complex128)
    done = at = 0
    while done < n:
        end = at + 2
        while end < 2 * n and s[end - 1] - s[end] <= 1e-10 * s[0]:
            end += 1
        end += (end - at) % 2
        W, at = np.array(Z[:, at:end]), end
        for _ in range(W.shape[1] // 2):
            P = V[:, :done]
            W = W - P @ (np.conj(P.T) @ W)
            v = W[:, int(np.argmax(_m._col_norms(W)))]
            v = v / _m._col_norms(v.reshape((-1, 1)))[0]
            v = v - P @ (np.conj(P.T) @ v)
            V[:, done] = v / _m._col_norms(v.reshape((-1, 1)))[0]
            done += 1
    W = M @ V
    # (columns this small are the rounding errors of zeros: U's are chosen, not computed)
    floor = 4 * m * _m._EPS * float(s[0])
    for _ in range(60):
        size = _m._col_norms(W)
        G = W / np.where(size > floor, size, _math.inf).reshape((1, -1))
        pairs = np.argwhere(np.triu(np.abs(np.conj(G.T) @ G), 1) > 4 * m * _m._EPS)
        if not len(pairs):
            break
        for i, j in pairs.tolist():
            x, y = W[:, i], W[:, j]
            a, b = _m._col_norms(W[:, [i, j]]).tolist()
            if not (a > floor and b > floor):
                continue
            g = complex(np.sum(np.conj(x / a) * (y / b)))
            if abs(g) <= _m._EPS:
                continue
            w = g.conjugate() / abs(g)
            z = (b / a - a / b) / (2 * abs(g))
            t = _math.copysign(1.0, z) / (abs(z) + _math.hypot(1.0, z))
            c = 1 / _math.hypot(1.0, t)
            for A in (W, V):
                x, y = np.array(A[:, i]), A[:, j] * w
                A[:, i], A[:, j] = c * (x - t * y), c * (t * x + y)
    size = _m._col_norms(W)
    order = np.argsort(-size, kind="stable")
    size, W, V = size[order], W[:, order], V[:, order]
    r = int(np.sum(size > floor))
    U = W[:, :r] / size[:r].reshape((1, -1))
    if r < (n if econ else m):
        U = np.concatenate([U, _beside(U, (n if econ else m) - r)], axis=1)
    return U, _m._scale2(size, -e) if e else size, V


@_bi("svd")
def svd_(nargout, x, *args):
    _m._need_float(x, "svd")
    M = _mat(x)
    opts = list(args)
    econ = False
    if opts and _istext(opts[0]) and _text(opts[0]).lower() == "econ":
        econ = True
        opts.pop(0)
    elif opts and _isnumlike(opts[0]) and not _istext(opts[0]) and _numel(opts[0]) == 1 and _scalar(opts[0]) == 0:
        # (svd(A, 0) is economy-size only for more rows than columns)
        econ = M.shape[0] > M.shape[1]
        opts.pop(0)
    form = "vector" if nargout <= 1 else "matrix"
    if opts and _istext(opts[0]) and _text(opts[0]).lower() in ("vector", "matrix"):
        form = _text(opts.pop(0)).lower()
    if opts:
        raise _err('svd: the options are "econ" or 0, then "vector" or "matrix".')
    # (real MATLAB: a NaN or Inf anywhere makes the singular values, U and V all NaN, S 0 off its diagonal: a
    # zero matrix's shapes, filled with NaN)
    nan = 0.0
    if not np.all(np.isfinite(M)):
        M, nan = np.zeros(M.shape, dtype=M.real.dtype), np.nan
    if nargout <= 1:
        s = _m._svals(M) + nan
        if form == "vector":
            return _unmat(s.reshape((-1, 1)))
        S = np.zeros((s.size, s.size) if econ else M.shape)
        for k in range(s.size):
            S[k, k] = s[k]
        return _unmat(S)
    if M.dtype.kind == "c" and M.size:
        U, s, V = _svd_complex(M, econ)
        Vh = np.conj(V.T)
    else:
        U, s, Vh = np.linalg.svd(M.real, full_matrices=False) if econ else _svd_full(M.real)
    U, s, Vh = U + nan, s + nan, Vh + nan
    if form == "vector":
        return [_unmat(U), _unmat(s.reshape((-1, 1))), _unmat(np.conj(Vh.T))]
    S = np.zeros((U.shape[1], Vh.shape[0]))
    for k in range(s.size):
        S[k, k] = s[k]
    return [_unmat(U), _unmat(S), _unmat(np.conj(Vh.T))]


@_bi("lu")
def lu_(nargout, x, *args):
    """lu as documented for an m-by-n matrix, real or complex: Gaussian
    elimination with partial pivoting (the first largest magnitude in the
    column), in single precision for a single A.  As reference LAPACK's
    dgetf2 forms them, the multipliers are by the pivot's reciprocal when
    the pivot is at least the smallest normal number, and by division below
    it, where the reciprocal would overflow.  Y = lu(A) holds U and L's
    multipliers in one matrix;
    [L, U] = lu(A) has L = P'*L, so that A = L*U; [L, U, P] = lu(A) has
    P*A = L*U, and with outputForm 'vector' P is the vector with
    A(P,:) = L*U.  The sparse forms with a column permutation Q, a scaling
    D or pivoting thresholds are refused."""
    form = "matrix"
    for o in args:
        if _istext(o) and _text(o).lower() in ("vector", "matrix"):
            form = _text(o).lower()
        else:
            raise _err("lu: pivoting thresholds are not supported in Sagebrush.")
    if nargout > 3:
        raise _err("lu: the column permutation Q and the scaling D are not supported in Sagebrush.")
    A = _mat(x)
    single = class_(x) == "single"
    dt = (np.complex64 if single else np.complex128) if A.dtype.kind == "c" else (np.float32 if single else np.float64)
    # (the smallest normal number of the precision: LAPACK's sfmin)
    sfmin = 1.1754943508222875e-38 if single else 2.2250738585072014e-308
    m, n = A.shape
    k = min(m, n)
    f = _m._lu_engine(A, dt, blocked=True)
    if f is not None:
        # (the packed factors split as the elimination below leaves them: below an exactly zero pivot, U keeps
        # its column's zeros, signed as they were, and L has +0)
        LU, perm_a, _sign, _info = f
        U = np.triu(LU[:k, :])
        L = np.tril(LU[:, :k], -1)
        for j in range(k):
            if LU[j, j] == 0:
                U[j + 1:, j] = LU[j + 1:k, j]
                L[j + 1:, j] = 0.0
        L[np.arange(k), np.arange(k)] = 1.0
        perm = [int(i) for i in perm_a]
    else:
        U = np.array(A, dtype=dt)
        L = np.zeros((m, k), dtype=dt)
        perm = list(range(m))
        for j in range(k):
            p = int(np.argmax(np.abs(U[j:, j]))) + j
            if p != j:
                U[[j, p], :] = U[[p, j], :]
                L[[j, p], :j] = L[[p, j], :j]
                perm[j], perm[p] = perm[p], perm[j]
            L[j, j] = 1.0
            if U[j, j] != 0:
                recip = abs(U[j, j]) >= sfmin
                r = (np.ones(1, dtype=dt) / U[j, j])[0] if recip else None
                for i in range(j + 1, m):
                    L[i, j] = U[i, j] * r if recip else U[i, j] / U[j, j]
                    U[i, j + 1:] = U[i, j + 1:] - L[i, j] * U[j, j + 1:]
                    U[i, j] = 0.0
        U = U[:k, :]
    if nargout <= 1:
        Y = np.zeros((m, n), dtype=dt)
        Y[:k, :] = U
        for j in range(k):
            Y[j + 1:, j] = L[j + 1:, j]
        return _unmat(Y)
    P = np.eye(m)[perm, :]
    if nargout == 2:
        # (P'*L, by moving L's rows: exact, and in L's precision)
        PL = np.zeros_like(L)
        PL[perm, :] = L
        return [_unmat(PL), _unmat(U)]
    Pout = _box(np.array([float(i + 1) for i in perm]).reshape((m, 1))) if form == "vector" else _unmat(P)
    return [_unmat(L), _unmat(U), Pout]


def _qr_pivoted(M, econ):
    """(Q, R, p) with M[:, p] = Q R: Householder's reflections with column pivoting (Businger and Golub's method).
    Before step j the column whose part from row j on has the largest 2-norm, the first of equals, changes places
    with column j. The reflection H = I - tau v v', v(1) = 1, takes that part (alpha; x) to (beta; 0), with beta real,
    |beta| its norm and beta's sign opposite to alpha's real part, so that alpha - beta doesn't cancel:
    v = (1; x / (alpha - beta)), tau = (beta - alpha) / beta. A part that already has this form is left as it is.
    Derived here: H' (alpha; x) = (beta; 0) follows from |alpha|^2 + |x|^2 = beta^2. The norms are computed anew at
    every step, as much work as the step itself."""
    if M.size and not np.all(np.isfinite(M)):
        raise _err("qr: the column permutation of a matrix with Inf or NaN is not supported in Sagebrush.")
    m, n = M.shape
    A = np.array(M, dtype=np.complex128 if M.dtype.kind == "c" else np.float64)
    # (every square below is of numbers scaled first; here: the norms must not overflow, nor the smallest numbers lose digits)
    up = 0
    big = float(max(np.max(np.abs(A.real)), np.max(np.abs(A.imag)))) if A.size else 0.0
    if big and not 2.0 ** -900 < big < 2.0 ** 960:
        up = 960 - _math.frexp(big)[1] if big > 1 else -_math.frexp(big)[1]
        A = _scaled(A, up)
    p = np.arange(n)
    steps = []
    for j in range(min(m, n)):
        c = j + int(np.argmax(_column_sizes(np.abs(A[j:, j:]))))
        if c != j:
            A[:, [j, c]] = A[:, [c, j]]
            p[[j, c]] = p[[c, j]]
        alpha = A[j, j]
        if np.any(A[j + 1:, j] != 0) or alpha.imag != 0:
            size = float(np.max(np.abs(A[j:, j])))
            size = size * _math.sqrt(float(np.sum(np.abs(A[j:, j] / size) ** 2)))
            beta = -_math.copysign(size, float(alpha.real))
            v = A[j:, j] / (alpha - beta)
            v[0] = 1
            tau = (beta - alpha) / beta
            A[j:, j + 1:] -= np.conj(tau) * v.reshape((-1, 1)) * (np.conj(v) @ A[j:, j + 1:]).reshape((1, -1))
            A[j, j] = beta
            A[j + 1:, j] = 0
            steps.append((j, v, tau))
    q = min(m, n) if econ else m
    Q = np.eye(m, q, dtype=A.dtype)
    for j, v, tau in reversed(steps):
        Q[j:, j:] -= tau * v.reshape((-1, 1)) * (np.conj(v) @ Q[j:, j:]).reshape((1, -1))
    return Q, _scaled(A[:q], -up), p


def _column_sizes(A):
    """numbers in the order of the 2-norms of the columns of A >= 0: the sums of the squares, or, where a square could
    underflow or overflow, the norms, each from its column times a power of two"""
    big = np.max(A, axis=0)
    if np.all((big == 0) | (big > 2.0 ** -400) & (big < 2.0 ** 400)):
        return np.sum(A ** 2, axis=0)
    e = [_math.frexp(b)[1] for b in big.tolist()]
    return np.array([_m._ldexp(_math.sqrt(sum(_m._ldexp(x, -k) ** 2 for x in c)), k) for c, k in zip(A.T.tolist(), e)])


def _scaled(A, k):
    """A times 2^k, in two steps, as 2^k alone may be no double"""
    return A * 2.0 ** (k // 2) * 2.0 ** (k - k // 2) if k else A


@_bi("qr")
def qr_(nargout, x, *args):
    """qr as documented: R = qr(A), [Q, R] = qr(A) with A = Q*R, "econ" (or
    0) for the first n columns of Q and rows of R when m > n, and
    [C, R] = qr(S, B) with C = Q'*B, from which X = R\\C solves S*X = B in
    the least-squares sense.  [Q, R, P] = qr(A) has A*P = Q*R with the
    columns ordered so that abs(diag(R)) decreases (_qr_pivoted); the
    outputForm "vector", or 0 for "econ", gives P as a row p with A(:, p) = Q*R."""
    args = list(args)
    B = None
    if args and not _istext(args[0]) and not _m._qr_econ_flag(args[0]):
        B = args.pop(0)
    econ = False
    form = None
    for o in args:
        if _istext(o) and _text(o).lower() == "econ":
            econ = True
        elif _istext(o) and _text(o).lower() in ("vector", "matrix"):
            if nargout < 3:
                raise _err("qr: the outputForm argument needs three outputs, [Q, R, P] = qr(...).")
            form = _text(o).lower()
        elif _m._qr_econ_flag(o):
            econ = True
            form = form or "vector"
        else:
            raise _err("qr: the option is not supported in Sagebrush.")
    if nargout > 3:
        raise _err("Too many output arguments.")
    M = _mat(x)
    if nargout == 3:
        if B is not None:
            raise _err("qr: [C, R, P] = qr(S, B), whose P reduces the fill-in of a sparse S, is not supported in Sagebrush.")
        Q, R, p = _qr_pivoted(M, econ)
        P = (p + 1.0).reshape((p.size, 1)) if form == "vector" else None
        return [_unmat(Q), _unmat(R), _unmat(np.eye(p.size)[:, p]) if P is None else _box(P)]
    if B is not None and nargout >= 2:
        # (C = Q'*B by applying qr's reflectors to B's columns, never forming Q, when that is less work
        # than forming Q: B with fewer columns than Q would have. The same factorization; C agrees with
        # Q'*B to rounding. Real double S and B only, of matching rows; anything else as before)
        Bm = _mat(B)
        m, n = M.shape
        qc = min(m, n) if econ else m
        if (M.dtype == np.float64 and Bm.dtype == np.float64 and M.ndim == 2 and Bm.ndim == 2
                and m > 0 and n > 0 and Bm.shape[0] == m and Bm.shape[1] < qc):
            import _nplinalg
            C, R = _nplinalg.qr_qtb(M, Bm, not econ)
            return [_unmat(C), _unmat(R)]
    Q, R = np.linalg.qr(M, mode="reduced" if econ else "complete")
    if B is not None:
        Bm = _mat(B)
        if Bm.shape[0] != M.shape[0]:
            raise _err("A and B must have the same number of rows.")
        if nargout < 2:
            raise _err("qr(S, B) returns C and R: call it with two outputs.")
        return [_unmat(np.conj(Q.T) @ Bm), _unmat(R)]
    if nargout <= 1:
        return _unmat(R)
    return [_unmat(Q), _unmat(R)]


@_bi("chol")
def chol_(nargout, x, *args):
    if nargout > 2:
        raise _err("chol: permutation outputs are not supported in Sagebrush.")
    if len(args) > 1 or (args and (not _istext(args[0]) or _text(args[0]) not in ("lower", "upper"))):
        raise _err("chol: triangle must be 'upper' or 'lower'.")
    lower = bool(args and _text(args[0]) == "lower")
    M = _mat(x)
    if M.shape[0] != M.shape[1]:
        raise _err("chol: input matrix must be square.")
    # The kernel reads the lower triangle. Default MATLAB chol reads the
    # upper triangle, even when the unused half is nonsymmetric.
    if not lower:
        M = np.conj(M.T)
    if nargout <= 1:
        try:
            L = np.linalg._chol(M, False, False)
        except np.linalg.LinAlgError as e:
            # (MATLAB's words and identifier, real MATLAB R2026b, a local run's rows 1 and 6)
            if "not positive definite" not in str(e):
                raise
            raise _err("Matrix must be positive definite.", "MATLAB:posdef")
        return _unmat(L if lower else np.conj(L.T))
    if M.dtype.kind == "c":
        raise _err("chol: complex matrices are not supported in Sagebrush.")
    import _nplinalg
    L, flag = _nplinalg.cholesky(M, True)
    if flag:
        q = int(flag) - 1
        L = L[:q, :q]
    return [_unmat(L if lower else np.conj(L.T)), float(flag)]


def _null_rational(x, M):
    """null(A, 'rational'): the page's rational basis from R = rref(A), one column per free (non-pivot) column j
    of R, with 1 in position j, 0 in the other free positions and -R(k, j) in the k-th pivot position; A*Z is
    then exactly zero for a small-integer A (null(ones(3),'r') is [-1 -1;1 0;0 1])"""
    cls = _m._float_class(x)
    m, n = M.shape
    R, p = _m._B["rref"].call(2, [x]) if M.size else (None, None)
    piv = [int(v) - 1 for v in _m._arr(p).reshape(-1)] if M.size else []
    R = _mat(R) if M.size else np.zeros((m, n))
    free = [j for j in range(n) if j not in piv]
    Z = np.zeros((n, len(free)), dtype=R.dtype)
    for c, j in enumerate(free):
        Z[j, c] = 1
        for k, pj in enumerate(piv):
            Z[pj, c] = -R[k, j]
    return _finish(np.ascontiguousarray(Z.T), cls)


@_bs("null")
def null_(x, tol=None):
    M = _m._svd_finite(_mat(x), "null")
    if tol is not None and _istext(tol):
        if _text(tol) not in ("r", "rational"):
            raise _err("null: the option must be 'rational' (or 'r') or a numeric tolerance, not '%s'." % _text(tol))
        return _null_rational(x, M)
    tol = _m._basis_tol(tol, "null")
    # (only a wide M has rows of V' past its singular values, which _svd_full chooses)
    U, s, Vh = _svd_full(M) if M.shape[0] < M.shape[1] else np.linalg.svd(M)
    cls = _m._float_class(x)
    # (the page's tol: singular values at or below it count as zero)
    r = _m._svd_count(s, M.shape, cls, tol)
    return _finish(np.array(np.conj(Vh[r:])), cls)


_m._keep_single("det")


_m._keep_single("svd")


_m._keep_single("qr", keep=(2,))


_m._keep_single("pinv")


_m._keep_single("cross", data=(0, 1))


_m._keep_single("eig", data=(0, 1))


# (chol's failure index p stays double)
_m._keep_single("chol", keep=(1,))


# (lu's permutation P stays double, as Octave gives it: lu's page does not give P's class)
_m._keep_single("lu", keep=(2,))


# (loaded lazily: wrapped for sparse arguments as the start's built-ins are, if sparse matrices are already active)
_m._lazy_loaded(__name__)
