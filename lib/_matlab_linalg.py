"""MATLAB's matrix factorizations and what is computed from them, for
lib/_matlab.py: eig, polyeig, svd, qr, lu, chol, ldl, det, pinv, null, cross,
schur, hess, balance, condeig, ordschur, ordeig, qz, ordqz, lsqminnorm,
icare and idare.
Not imported by MATLAB mode's start: the first call of one of them loads this
file (its own chunk, matlab-numeric, web/lib-chunks.mts).
"""

import math as _math
from contextlib import contextmanager as _contextmanager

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
    for A*V = B*V*D (and W'*A = D*W'*B), the balanceOption, the algorithms
    "chol" and "qz", and the outputForm "vector" or "matrix".  Real matrices:
    the symmetric eigenproblem (tred2 and tql2, from JAMA) or the general one
    (LAPACK's dgeev), in Sagebrush's numpy; complex ones:
    engine/algo-eigen-eig-dense.  The general one balances A first,
    as the page's default "balance" does, and "nobalance" turns it off.  eig(A, B) with a
    symmetric A and a symmetric positive definite B is the page's "chol"
    algorithm: the symmetric problem of L^-1 A L^-T, B = L L', V B-normalized
    as the page says.  Otherwise, and for "qz", it is the QZ algorithm
    (engine/algo-linear-qz), or for real matrices the eigenproblem of B \\ A
    where the vectors show that its result is as good, which is faster for
    large ones.  W comes from the transposed problem, each vector matched to its
    eigenvalue; W = V for the real symmetric standard problem and on the
    Cholesky path.  Single inputs give single outputs, computed in double.

    Sagebrush's own choices: W for the standard nonsymmetric problem, and V
    and W of the generalized one, have columns of 2-norm 1 (the page leaves
    their norms open), while the Cholesky path has W = V with
    V'*B*V = I; "chol" is refused unless A and B are symmetric and B is
    positive definite (chol(B) succeeds), rather than falling back to
    QZ when it was asked for; a pencil that can't be told from a singular
    one, for which every number is an eigenvalue, gives a warning"""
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
    whole = A.dtype.kind == "c" or (B is not None and B.dtype.kind == "c")
    if A.size and not np.all(np.isfinite(A)) or (B is not None and B.size and not np.all(np.isfinite(B))):
        raise _err("eig: the input must not contain Inf or NaN.")
    single = class_(x) == "single" or any(_isnumlike(a) and not _istext(a) and class_(a) == "single" for a in args)
    A = A.astype(complex if whole else float)
    W = None
    # (squares of values must neither overflow nor underflow: A, and B, scaled by a power of two when the largest entry
    # is past LAPACK's bounds for it, 2^459 and 2^-459 (dgeev, dggev) or for a symmetric A 2^485 and 2^-485 (dsyev);
    # the eigenvalues are scaled back. B's power is even, for the vectors with V'*B*V = I)
    lim = 485 if B is None and np.array_equal(A, A.T) else 459
    ka = 0 if whole and B is None else _m._extreme(A, -lim, lim)
    if ka:
        A = _m._scale2(A, ka)
    kb = 0
    if B is not None:
        B = B.astype(A.dtype)
        kb = _m._extreme(B, -459, 459)
        kb -= kb % 2
        if kb:
            B = _m._scale2(B, kb)
    if whole and B is None:
        w, V, W = _eig_complex(A, nargout, algo != "nobalance")
    elif B is None:
        if np.array_equal(A, A.T):
            w, V = np.linalg.eigh(A)
            W = V
        else:
            w, V = np.linalg._eig(A, algo != "nobalance") if nargout > 1 else (np.linalg._eigvals(A, algo != "nobalance"), A)
    else:
        L = None
        if algo != "qz" and np.array_equal(A, np.conj(A.T)) and np.array_equal(B, np.conj(B.T)):
            try:
                if whole:
                    from scipy.linalg import cholesky
                    L = cholesky(B, lower=True)
                else:
                    L = np.linalg._chol(B, False, False)
            except Exception:
                L = None
        if algo == "chol" and L is None:
            raise _err("eig: the \"chol\" algorithm needs a symmetric A and a symmetric positive definite B; "
                       "Sagebrush does not fall back to another algorithm when it is asked for.")
        if L is not None:
            if whole:
                from scipy.linalg import solve_triangular
                Li = solve_triangular(L, np.eye(len(L)), lower=True)
            else:
                Li = np.linalg.inv(L)
            C = Li @ A @ np.conj(Li.T)
            w, Y = np.linalg.eigh((C + np.conj(C.T)) / 2)
            V = _m._scale2(np.conj(Li.T) @ Y, kb // 2)
            W = V
        else:
            w, V, W = _pencil(A, B, nargout == 3, algo)
    if np.iscomplexobj(w) and not np.any(np.imag(w)):
        w = np.real(w)
        V = V if whole else np.real(V)
    if nargout == 3 and W is None:
        W = _left_vectors(A, B, w, algo != "nobalance")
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


def _eig_complex(A, nargout, balance):
    """the eigenvalues of a complex matrix, V and W, as far as nargout asks for them; for a Hermitian one the
    eigenvalues are real and ascending and W is V"""
    from _packs.eigen_eig_dense import eig, eigh
    vectors = nargout > 1
    if np.array_equal(A, np.conj(A.T)):
        w, *V = eigh(A, vectors=vectors)
        return w, V[0] if V else None, V[0] if V else None
    w, *VW = eig(A, balance=balance, left=nargout == 3, right=vectors)
    return w, VW[-1] if VW else None, VW[0] if nargout == 3 else None


def _square_finite(x, name):
    """x as a square matrix, float64 or complex128, with no Inf or NaN"""
    _m._need_float(x, name)
    A = _mat(x)
    _m._square(A)
    if not np.all(np.isfinite(A)):
        raise _err("%s: the input must not contain Inf or NaN." % name)
    return A.astype(np.complex128 if A.dtype.kind == "c" else np.float64)


def _outputs(name, nargout, most):
    if nargout > most:
        raise _err("Too many output arguments.")


@_bi("schur")
def schur_(nargout, x, mode="real"):
    """schur as its page describes it: T = schur(A), [U, T] = schur(A) with A = U*T*U', and the mode of a real A:
    "real" (T with a 2-by-2 block for a pair of complex eigenvalues) or "complex" (T triangular, and complex if an
    eigenvalue is)"""
    from scipy.linalg import rsf2csf, schur
    _outputs("schur", nargout, 2)
    mode = _text(mode).lower() if _istext(mode) else mode
    if mode not in ("real", "complex"):
        raise _err("schur: the mode must be 'real' or 'complex'.")
    T, U = schur(_square_finite(x, "schur"))
    if mode == "complex" and T.dtype.kind != "c" and np.any(np.diag(T, -1)):
        T, U = rsf2csf(T, U)
    return [_unmat(U), _unmat(T)] if nargout > 1 else _unmat(T)


@_bi("hess")
def hess_(nargout, x):
    """H = hess(A) and [P, H] = hess(A), A = P*H*P' (hess(A, B) isn't there)"""
    from scipy.linalg import hessenberg
    _outputs("hess", nargout, 2)
    H, P = hessenberg(_square_finite(x, "hess"), calc_q=True)
    return [_unmat(P), _unmat(H)] if nargout > 1 else _unmat(H)


@_bi("balance")
def balance_(nargout, x, option=None):
    """B = balance(A), [T, B] = balance(A) with B = T\\A*T, [S, P, B] = balance(A) with T(:,P) = diag(S), and
    balance(A, "noperm"), without the permutation"""
    from _packs.eigen_eig_dense import balance
    _outputs("balance", nargout, 3)
    if option is not None and not (_istext(option) and _text(option).lower() == "noperm"):
        raise _err("balance: the option must be 'noperm'.")
    T, B, S, P = balance(_square_finite(x, "balance"), option is None)
    return [_unmat(S), _unmat(P), _unmat(B)] if nargout == 3 else [_unmat(T), _unmat(B)] if nargout == 2 else _unmat(B)


@_bi("condeig")
def condeig_(nargout, x):
    """c = condeig(A), the condition numbers of A's eigenvalues, and [V, D, s] = condeig(A)"""
    from _packs.eigen_eig_dense import condeig
    _outputs("condeig", nargout, 3)
    V, w, c = condeig(_square_finite(x, "condeig"))
    if not np.any(w.imag):
        w = w.real
    return [_unmat(V), _unmat(np.diag(w)), _unmat(c)][:nargout] if nargout > 1 else _unmat(c)


def _pencil(A, B, left, algo):
    """(w, V, W or None) of A V = B V diag(w), columns of 2-norm 1; algo "qz": by the QZ algorithm in any case"""
    found, error = None, np.inf
    if algo != "qz" and A.dtype.kind != "c":
        try:
            w, V = np.linalg._eig(np.linalg.solve(B, A) if len(A) else A)
            w, V = np.asarray(w), np.asarray(V)
            W = _left_vectors(A, B, w) if left else None
            error = np.linalg._pencil_error(A, B, w.astype(complex), V) if len(A) else 0.0
            if left and len(A):
                error = np.maximum(error, np.linalg._pencil_error(A.T, B.T, np.conj(w).astype(complex), W))
            found = w, V, W
        except (np.linalg.LinAlgError, ValueError):
            # (B is singular, or B \\ A leaves the range of numbers)
            pass
        if error <= 4 * len(A) * _EPS_D:
            return found
    try:
        qz = _qz_side()
        with _qz_errors("eig"):
            _, _, w, W, V, singular = qz.eig(A, B, left, True)
    except (ImportError, RuntimeError):
        # (the kernel can't be had, without a connection say: B \\ A's, unless half of the digits are lost)
        if error <= 2.0 ** -26:
            return found
        raise
    if singular:
        _singular_pencil("eig")
    return w, V, W


def _qz_side():
    from _packs import linear_qz
    return linear_qz


@_contextmanager
def _qz_errors(name):
    """an error of the kernel as one of a MATLAB function"""
    qz = _qz_side()
    try:
        yield
    except qz.QZError as e:
        if e.code == qz.NOT_SCHUR:
            raise _err("%s: the matrices are no factors of a qz decomposition." % name) from None
        raise _err("%s: %s." % (name, e)) from None


def _singular_pencil(name):
    _m.warning_("%s: the pencil (A, B) cannot be told from a singular one, for which every number is an eigenvalue: the "
                "eigenvalues are arbitrary." % name, "Sagebrush:qz:singularPencil")


@_bi("polyeig")
def polyeig_(nargout, *coefficients):
    """polyeig as its documentation page describes it: e = polyeig(A0, A1, ..., Ap), the p*n eigenvalues x of
    (A0 + x*A1 + ... + x^p*Ap)*v = 0; [X, e] = polyeig(...) with the vectors v as X's columns, and [X, e, s] with
    the eigenvalues' condition numbers.  polyeig(A) is eig(A).  Real or complex, double or single (computed in
    double), dense.

    Sagebrush's own choices, where the page says nothing: the eigenvalues are in ascending order of abs(e), then of
    their angle, infinite ones last (polyeig(A): eig's order); X's columns have 2-norm 1, their first largest entry real
    and positive; s is the condition number of e as a point (alpha, beta), e = alpha/beta, for changes of each
    coefficient relative to its Frobenius norm, so it is a number for e = 0 and Inf too, and also where A0 and Ap are
    both singular.  A warning says so when the eigenvalues are arbitrary (det(A0 + x*A1 + ...) = 0 for every x), when
    some may be missing, or when they are inaccurate."""
    if not coefficients:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    if nargout > 3:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    for a in coefficients:
        _m._need_float(a, "polyeig")
    A = [_mat(a) for a in coefficients]
    if any(a.shape != A[0].shape or a.shape[0] != a.shape[1] for a in A):
        raise _err("polyeig: the coefficient matrices must be square and of the same size.")
    if not all(np.all(np.isfinite(a)) for a in A):
        raise _err("polyeig: the input must not contain Inf or NaN.")
    single = any(class_(a) == "single" for a in coefficients)

    def out(a):
        return _finish(_farr(_unmat(a)), "single" if single else "double")
    if len(A) == 1 and not (A[0].dtype.kind == "c" and np.any(A[0].imag)):
        A = A[0].real
        if nargout <= 1:
            return out(_mat(eig_(1, _unmat(A))))
        V, e = (_mat(v) for v in eig_(2, _unmat(A), _m.Char("vector")))
        return [out(V), out(e)] + ([out(_eig_condition(A, V, e))] if nargout == 3 else [])
    hermitian = len(A) == 1 and np.array_equal(A[0], np.conj(A[0].T))
    if len(A) == 1:
        A.append(-np.eye(len(A[0])))
    from _packs import spectra_polyeig as _pack
    try:
        r = _pack.solve(A, nargout == 3)
    except ValueError as e:
        raise _err("polyeig: %s." % e)
    n, z = len(A[0]), r.z.real if hermitian else r.z
    if r.singular:
        _m.warning_("polyeig: the matrix polynomial is singular, or too close to a singular one to tell: its eigenvalues are "
                    "not well determined, and these may be arbitrary.", "Sagebrush:polyeig:singular")
    elif not r.complete:
        _m.warning_("polyeig: these eigenvalues do not fit the determinant of the matrix polynomial: some may be missing or "
                    "inaccurate.", "Sagebrush:polyeig:incomplete")
    elif r.error > max(1e-13, 100 * n * _EPS_D):
        _m.warning_("polyeig: some eigenvalues are inaccurate: the largest relative backward error is %.1e." % r.error,
                    "Sagebrush:polyeig:inaccurate")
    elif r.blind:
        _m.warning_("polyeig: at some sizes of x the matrix polynomial is singular to working precision, so it could not be "
                    "checked that no eigenvalue is missing there.", note=True)
    if nargout <= 1:
        return out(z)
    return [out(r.x), out(z)] + ([out(r.condition)] if nargout == 3 else [])


def _eig_condition(A, V, e):
    """the condition numbers of polyeig(A)'s eigenvalues, defined as for more coefficients: with the left vectors y
    from V's inverse (y'*v = 1), norm(y)*sqrt(norm(A,'fro')^2 + abs(e)^2*n)/(1 + abs(e)^2)"""
    e, n = np.abs(e).reshape(-1), len(A)
    with np.errstate(all="ignore"):
        inverse = _m._lu_solve_through(V.astype(np.complex128), np.eye(n, dtype=np.complex128)) if n else np.zeros((0, 0))
        y = np.sqrt(np.sum(np.abs(inverse) ** 2, axis=1))
    if not np.all(np.isfinite(y)):
        # (parallel vectors: only the eigenvalues they belong to have no finite condition number)
        W = _left_vectors(A, None, _mat(eig_(1, _unmat(A))).reshape(-1))
        with np.errstate(divide="ignore"):
            y = 1 / np.abs(np.sum(np.conj(W) * V, axis=0))
    h = np.hypot(1.0, e)
    return y * np.hypot(np.linalg.norm(A) / h, e / h * _math.sqrt(n)) / h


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


def _qz_matrices(name, *xs):
    """the arguments as square matrices of one size, all complex if one is"""
    ms = []
    for x in xs:
        if not _isnumlike(x) or _istext(x):
            raise _err("%s: the matrices must be of class double or single, not %s." % (name, class_(x)))
        _m._need_float(x, name)
        M = _mat(x)
        _m._square(M)
        if ms and M.shape != ms[0].shape:
            raise _err("%s: the matrices must be of the same size." % name)
        ms.append(M)
    dt = complex if any(M.dtype.kind == "c" for M in ms) else float
    return [M.astype(dt) for M in ms]


@_bi("qz")
def qz_(nargout, *args):
    """[AA, BB, Q, Z, V, W] = qz(A, B, mode): Q*A*Z = AA and Q*B*Z = BB, Q and Z unitary, BB upper triangular with a
    diagonal >= 0, as the page describes it.  AA is upper triangular in the "complex" mode, the default (real for real
    matrices with real eigenvalues), and quasitriangular in the "real" one.  V and W have the right and the left
    eigenvectors, the largest |re| + |im| of each 1; in the "real" mode a pair has the real and the imaginary part of the one
    whose eigenvalue has the positive imaginary part.  The order of the eigenvalues can differ from MATLAB's."""
    if len(args) not in (2, 3):
        raise _err("Not enough input arguments." if len(args) < 2 else "Too many input arguments.",
                   "MATLAB:minrhs" if len(args) < 2 else "MATLAB:maxrhs")
    if nargout > 6:
        raise _err("Too many output arguments.")
    mode = _text(args[2]).lower() if len(args) == 3 and _istext(args[2]) else "complex" if len(args) == 2 else None
    if mode not in ("complex", "real"):
        raise _err("qz: the mode must be 'complex' or 'real'.")
    A, B = _qz_matrices("qz", *args[:2])
    if mode == "real" and A.dtype.kind == "c":
        raise _err("qz: the mode 'real' is for real matrices.")
    side = _qz_side()
    with _qz_errors("qz"):
        form, _, _, w, singular = side.schur(A, B)
        if mode == "complex" and np.any(w.imag):
            A, B = A.astype(complex), B.astype(complex)
            form, _, _, w, singular = side.schur(A, B)
        if singular:
            _singular_pencil("qz")
        S, T, Q, Z = form
        out = [S, T, np.conj(Q.T), Z]
        if nargout > 4:
            _, _, u, W, V, _ = side.eig(A, B, nargout > 5, True)
            # (the same steps, so the same order)
            if not np.allclose(u, w, rtol=1e-6, atol=0, equal_nan=True):
                raise _err("qz: the eigenvectors could not be matched to the eigenvalues.")
            pair = np.nonzero(w.imag > 0)[0] if mode == "real" else []
            for X in ([V, W] if nargout > 5 else [V]):
                X = X / (np.abs(X.real) + np.abs(X.imag)).max(axis=0, initial=0)
                if len(pair):
                    X[:, pair + 1] = X[:, pair].imag
                    X = X.real
                out.append(X)
    out = [_unmat(X) for X in out[:max(nargout, 1)]]
    return out if nargout > 1 else out[0]


@_bi("ordqz")
def ordqz_(nargout, *args):
    """[AAS, BBS, QS, ZS] = ordqz(AA, BB, Q, Z, select), keyword or clusters: the factors of qz with the chosen eigenvalues in the
    leading blocks, or the clusters in descending order, as the page describes it; of a pair both have the larger number.
    Refused, with an error: factors that aren't qz's, and an exchange that rounding errors would spoil."""
    if len(args) != 5:
        raise _err("Not enough input arguments." if len(args) < 5 else "Too many input arguments.",
                   "MATLAB:minrhs" if len(args) < 5 else "MATLAB:maxrhs")
    if nargout > 4:
        raise _err("Too many output arguments.")
    S, T, Q, Z = _qz_matrices("ordqz", *args[:4])
    side, order = _qz_side(), args[4]
    with _qz_errors("ordqz"):
        if _istext(order):
            alpha, beta, _ = side.ordeig(S, T)
            size, finite, known = np.abs(alpha), beta != 0, (beta != 0) | (alpha != 0)
            region = {"lhp": finite & (alpha.real < 0), "rhp": np.where(finite, alpha.real >= 0, known),
                      "udi": size < beta, "udo": known & (size >= beta)}
            if _text(order) not in region:
                raise _err("ordqz: the keyword must be 'lhp', 'rhp', 'udi' or 'udo'.")
            clusters = region[_text(order)]
        else:
            clusters = _farr(order).reshape(-1) if _isnumlike(order) else np.zeros(0)
            if len(clusters) != len(S) or not _isnumlike(order):
                raise _err("ordqz: select or clusters must have an element for each eigenvalue.")
            if type(order) is not bool and class_(order) != "logical" and (
                    clusters.dtype.kind == "c" or not np.all((clusters >= 1) & (clusters == np.floor(clusters)) & np.isfinite(clusters))):
                raise _err("ordqz: clusters must be positive integers, and select a logical vector.")
        ranks = np.unique(clusters, return_inverse=True)[1].reshape(-1)
        (S, T, Q, Z), _, _, _, _, refused = side.reorder(S, T, np.conj(Q.T), Z, ranks)
    if refused:
        raise _err("ordqz: the eigenvalues could not be reordered: two of them are too close to exchange them in "
                   "double precision.")
    out = [_unmat(X) for X in (S, T, np.conj(Q.T), Z)[:max(nargout, 1)]]
    return out if nargout > 1 else out[0]


@_bi("ordeig")
def ordeig_(nargout, *args):
    """E = ordeig(T) or ordeig(AA, BB): the eigenvalues of a quasitriangular matrix or pair in the order of its diagonal, a
    column; of a pair the one with positive imaginary part first.  A matrix that is not quasitriangular is refused."""
    if len(args) not in (1, 2):
        raise _err("Not enough input arguments." if not args else "Too many input arguments.",
                   "MATLAB:minrhs" if not args else "MATLAB:maxrhs")
    if nargout > 1:
        raise _err("Too many output arguments.")
    if len(args) == 1:
        from _packs import linear_schur_reorder
        return linear_schur_reorder.matlab_ordeig(args[0])
    S, T = _qz_matrices("ordeig", *args)
    with _qz_errors("ordeig"):
        w = _qz_side().ordeig(S, T)[2]
    return _unmat(w.reshape((-1, 1)))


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
    U, s, Vh = np.linalg.svd(M, full_matrices=not econ)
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


@_bi("qr")
def qr_(nargout, x, *args):
    """qr as documented: R = qr(A), [Q, R] = qr(A) with A = Q*R, "econ" (or
    0) for the first n columns of Q and rows of R when m > n, and
    [C, R] = qr(S, B) with C = Q'*B, from which X = R\\C solves S*X = B in
    the least-squares sense.  [Q, R, P] = qr(A) of a full A has A*P = Q*R
    and abs(diag(R)) decreasing; P is a vector, A(:,P) = Q*R, with "vector"
    or 0.  A sparse A's P, or that of qr(S, B), is refused."""
    args = list(args)
    B = None
    if args and not _istext(args[0]) and not _m._qr_econ_flag(args[0]):
        B = args.pop(0)
    econ, form = False, None
    for o in args:
        if _istext(o) and _text(o).lower() == "econ":
            econ = True
        elif _istext(o) and _text(o).lower() in ("vector", "matrix"):
            if nargout < 3:
                raise _err("qr: the outputForm argument needs three outputs, [Q, R, P] = qr(...).")
            form = _text(o).lower()
        elif _m._qr_econ_flag(o):
            # (qr(A, 0) is qr(A, "econ", "vector"))
            econ, form = True, form or "vector"
        else:
            raise _err("qr: the option is not supported in Sagebrush.")
    if nargout > 3:
        raise _err("Too many output arguments.", "MATLAB:maxlhs")
    if nargout == 3 and B is not None:
        raise _err("qr: the column permutation P of [C, R, P] = qr(S, B) is not supported in Sagebrush.")
    M = _mat(x)
    if nargout == 3:
        from _packs.leastsq_cod_lstsq import matlab_qr
        return matlab_qr(M, econ, form == "vector")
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


@_bs("lsqminnorm")
def lsqminnorm_(a, b, *args):
    """lsqminnorm(A, B[, tol][, "warn"][, RegularizationFactor=alpha]): of
    all X for which norm(A*X-B) is least the one of least norm, by the
    complete orthogonal decomposition; the rank is the number of diagonal
    elements of R in [Q, R, p] = qr(A, 0) over tol in absolute value"""
    from _packs.leastsq_cod_lstsq import matlab_lsqminnorm
    return matlab_lsqminnorm(a, b, args)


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


@_bi("ldl")
def ldl_(nargout, x, *args):
    """ldl as documented for a full matrix, taken to be Hermitian from its lower triangle or, with 'upper', its upper one:
    [L, D, P] with P'*A*P = L*D*L' (U'*D*U), [L, D] with P folded in, so that A = L*D*L', L alone, and with 'vector' P as
    the vector with A(P,P) = L*D*L'.  The pivots are those of rook pivoting, which keeps L bounded."""
    lower, vector = True, False
    for o in args:
        t = _text(o).lower() if _istext(o) else None
        if t in ("lower", "upper"):
            lower = t == "lower"
        elif t == "vector":
            vector = True
        else:
            raise _err("ldl: the options are 'upper', 'lower' and 'vector'; the pivot tolerance THRESH, for sparse matrices, is not "
                       "supported in Sagebrush.")
    if nargout > 3:
        raise _err("ldl: the scaling S, for sparse matrices, is not supported in Sagebrush.")
    _m._need_float(x, "ldl")
    M = _mat(x)
    if M.shape[0] != M.shape[1]:
        raise _err("ldl: input matrix must be square.")
    n = M.shape[0]
    if not np.isfinite(np.tril(M) if lower else np.triu(M)).all():
        raise _err("ldl: the matrix must not contain NaN or Inf.")
    from _packs import linear_ldl_bk as _side
    try:
        L, D, p = _side.matlab_ldl(np.tril(M) if lower else np.triu(M), lower)
    except np.linalg.LinAlgError as e:
        raise _err("ldl: %s." % e)
    if nargout < 3:
        F = np.zeros_like(L)
        if lower:
            F[p, :] = L
        else:
            F[:, p] = L
        return _unmat(F) if nargout < 2 else [_unmat(F), _unmat(D)]
    P = _box((p + 1.0).reshape((n, 1))) if vector else _unmat(np.eye(n)[:, p])
    return [_unmat(L), _unmat(D), P]


@_bi("icare")
def icare_(nargout, *args):
    """[X, K, L, info] = icare(A, B, Q, R, S, E, G): the stabilizing solution of the continuous-time Riccati equation"""
    from _packs.mateq_mateq import matlab_riccati
    return matlab_riccati(False, nargout, args)


@_bi("idare")
def idare_(nargout, *args):
    """[X, K, L, info] = idare(A, B, Q, R, S, E): the stabilizing solution of the discrete-time Riccati equation"""
    from _packs.mateq_mateq import matlab_riccati
    return matlab_riccati(True, nargout, args)


@_bs("null")
def null_(x, tol=None):
    M = _m._svd_finite(_mat(x), "null")
    if tol is not None and _istext(tol):
        if _text(tol) not in ("r", "rational"):
            raise _err("null: the option must be 'rational' (or 'r') or a numeric tolerance, not '%s'." % _text(tol))
        # (lib/_matlab_null_rational.py; eps is that of A's class)
        from _matlab_null_rational import null_rational
        cls = _m._float_class(x)
        if cls == "single":
            M = M.astype(np.complex64 if M.dtype.kind == "c" else np.float32)
        try:
            Z = null_rational(M)
        except ValueError as e:
            raise _err(str(e))
        return _finish(np.ascontiguousarray(Z.T).astype(np.complex128 if Z.dtype.kind == "c" else np.float64), cls)
    tol = _m._basis_tol(tol, "null")
    U, s, Vh = np.linalg.svd(M)
    cls = _m._float_class(x)
    # (the page's tol: singular values at or below it count as zero)
    r = _m._svd_count(s, M.shape, cls, tol)
    return _finish(np.array(np.conj(Vh[r:])), cls)


_m._keep_single("det")


_m._keep_single("svd")


# (P is double)
_m._keep_single("qr", keep=(2,))


_m._keep_single("pinv")


_m._keep_single("cross", data=(0, 1))


_m._keep_single("eig", data=(0, 1))


for _n in ("schur", "hess", "balance", "condeig"):
    _m._keep_single(_n)


for _n, _d in (("qz", (0, 1)), ("ordqz", (0, 1, 2, 3)), ("ordeig", (0, 1))):
    _m._keep_single(_n, data=_d)


# (chol's failure index p stays double)
_m._keep_single("chol", keep=(1,))


_m._keep_single("ldl", keep=(2,))


# (lu's permutation P stays double, as Octave gives it: lu's page does not give P's class)
_m._keep_single("lu", keep=(2,))


@_bi("ordschur")
def ordschur_(nargout, U, T, order):
    """[US, TS] = ordschur(U, T, select), ordschur(U, T, keyword) and ordschur(U, T, clusters): the Schur form
    U*T*U' with the selected eigenvalues, or the clusters with the largest numbers, first"""
    from _packs import linear_schur_reorder as _side
    return _side.matlab_ordschur(nargout, U, T, order)


_m._keep_single("ordschur", data=(0, 1))


# (loaded lazily: wrapped for sparse arguments as the start's built-ins are, if sparse matrices are already active)
_m._lazy_loaded(__name__)
