"""MATLAB's sqrtm, logm and funm, and expm's triangular case: the complex Schur form (Householder reduction to
Hessenberg form, then shifted QR), the Bjorck-Hammarling square root, scaling and squaring and inverse scaling and
squaring on triangular matrices, and the Schur-Parlett method, for lib/_matlab_numeric.py.  Loaded lazily:
lib/_matlab_numeric.py's sqrtm, logm and funm and lib/_matlab.py's expm import this module inside their bodies the
first time they need it (MATLAB mode's start doesn't import it, so it is in its own lazy chunk, matlab-matfun,
web/lib-chunks.mts).
"""

import cmath as _cmath
import math as _math
from fractions import Fraction

import numpy as np

import _matlab as _m
from _matlab import _err, _mat, _unmat, _box, _arr
from _matlab_numeric import _square

# ---- matrix functions (moved from lib/_matlab_numeric.py, which keeps the built-ins' entry points)


def _cdiv_right(A, V):
    """A / V for complex matrices: (V^T \\ A^T)^T, through the LU that takes complex values"""
    X = _m._lu_solve_through(np.array(V.T), np.array(A.T))
    return np.array(X.T)


def _inv(M):
    n = M.shape[0]
    return _m._lu_solve_through(np.array(M, dtype=np.complex128), np.eye(n, dtype=np.complex128))


def _norm1(M):
    return float(np.max(np.sum(np.abs(M), axis=0))) if M.size else 0.0


def _well_diagonalizable(A):
    """whether A's eigenvectors are a well-conditioned basis (else f(A) by them is inaccurate, its error
    about cond(V) eps: a 1-norm condition number below 1e5, Sagebrush's bound)"""
    if np.array_equal(A, np.conj(A.T)):
        return True
    w, V = np.linalg._eig(A)
    V = np.asarray(V).astype(np.complex128)
    with np.errstate(all="ignore"):
        Vi = _inv(V)
    c = _norm1(V) * _norm1(Vi)
    return np.isfinite(c) and c < 1e5


_EPS = 2.220446049250313e-16


def _triangular(A):
    """'upper' or 'lower' when A is exactly triangular (a diagonal A is 'upper'), else None"""
    if not np.any(np.tril(A, -1)):
        return "upper"
    if not np.any(np.triu(A, 1)):
        return "lower"
    return None


def _tri_perm(A):
    """an ordering p of A's indices with A[p][:, p] upper triangular (the identity for an upper triangular A, the
    reversal for a lower triangular one), else None: A permuted to triangular form, exactly, as a balancing's
    permutation step does (each a_ij != 0 off the diagonal puts i before j; there is such an order when those
    entries make no cycle).  A defective A with a huge entry, [1 0 0; 0 1 1; 1e16 0 1], is
    then evaluated from its own entries, where any Schur form's eigenvalues are perturbed by (eps 1e16)^(1/3)."""
    n = A.shape[0]
    kind = _triangular(A)
    if kind == "upper":
        return np.arange(n)
    if kind == "lower":
        return np.arange(n)[::-1]
    B = np.array(A != 0, dtype=np.int64)
    B[np.arange(n), np.arange(n)] = 0
    indeg = np.sum(B, axis=0)
    used = np.zeros(n, dtype=bool)
    p = []
    for _ in range(n):
        free = np.nonzero((indeg == 0) & ~used)[0]
        if free.size == 0:
            return None
        k = int(free[0])
        used[k] = True
        p.append(k)
        indeg = indeg - B[k]
    return np.array(p)


def _givens(x, y):
    """c (real), s and r with [c s; -conj(s) c] [x; y] = [r; 0]"""
    x, y = complex(x), complex(y)
    if y == 0:
        return 1.0, 0j, x
    ax, ay = abs(x), abs(y)
    if ax == 0:
        return 0.0, y.conjugate() / ay, complex(ay)
    nrm = _math.hypot(ax, ay)
    ph = x / ax
    return ax / nrm, ph * y.conjugate() / nrm, ph * nrm


def _rot_rows(M, p, c, s, j0=0):
    """rows p and p+1 of M (from column j0) times [c s; -conj(s) c]"""
    a = np.array(M[p, j0:])
    b = np.array(M[p + 1, j0:])
    M[p, j0:] = c * a + s * b
    M[p + 1, j0:] = c * b - s.conjugate() * a


def _rot_cols(M, p, c, s, i1=None):
    """columns p and p+1 of M (rows above i1) times [c s; -conj(s) c]^H"""
    i1 = M.shape[0] if i1 is None else i1
    a = np.array(M[:i1, p])
    b = np.array(M[:i1, p + 1])
    M[:i1, p] = c * a + s.conjugate() * b
    M[:i1, p + 1] = c * b - s * a


def _negligible(H, l, small):
    """whether H's subdiagonal entry h = H[l, l-1] may be set to zero: relatively small, h <= eps (|H[l-1, l-1]| +
    |H[l, l]|) (the neighbouring subdiagonal entries when both are zero), and also small against the coupling it
    makes with H[l-1, l] (Ahues and Tisseur's test, LAPACK's): min(|h|, |H[l-1,l]|) max(|h|, |H[l-1,l]|) <= eps
    max(|a|, |a-b|) min(|a|, |a-b|) (a = H[l, l], b = H[l-1, l-1]), up to their common scale.  The first test alone
    zeros a tiny h against a huge H[l-1, l] whose product moves the eigenvalues: [1 1e16; 1e-16 2]'s 1e-16."""
    h = abs(complex(H[l, l - 1]))
    if h == 0:
        return True
    a, b = complex(H[l, l]), complex(H[l - 1, l - 1])
    tst = abs(a) + abs(b)
    if tst == 0:
        if l >= 2:
            tst += abs(complex(H[l - 1, l - 2]))
        if l + 1 < H.shape[0]:
            tst += abs(complex(H[l + 1, l]))
    if not h <= _EPS * tst:
        return False
    u = abs(complex(H[l - 1, l]))
    ab, ba = max(h, u), min(h, u)
    aa, bb = max(abs(a), abs(b - a)), min(abs(a), abs(b - a))
    s = aa + ab
    return ba * (ab / s) <= max(small, _EPS * (bb * (aa / s)))


def _schur(A):
    """the complex Schur form A = Q T Q^H (Q unitary, T upper triangular). A with only very small entries, whose squares
    vanish, is scaled up first, exactly; one with very large entries is scaled down only where they overflow, as its
    smallest entries may count: -2^-660 in [-1 2^660; -2^-660 -1], whose eigenvalues are -1+-i"""
    H = np.array(A, dtype=np.complex128)
    far = max(_m._extreme(H, -300, 1100), 0)
    try:
        with np.errstate(all="ignore"):
            Q, T = _schur_of(_m._scale2(H, far) if far else np.array(H))
    except ArithmeticError:
        far = _m._extreme(H, -300, 480)
        if far >= 0:
            raise _err("The Schur decomposition did not converge.") from None
        try:
            Q, T = _schur_of(_m._scale2(H, far))
        except ArithmeticError:
            raise _err("The Schur decomposition did not converge.") from None
    return Q, _m._scale2(T, -far) if far else T


def _schur_of(H):
    """_schur without scaling, H overwritten: Householder reflections to Hessenberg form, then the QR algorithm with
    Wilkinson's shifts (an exceptional shift after 10 steps without a deflation), by Givens rotations; an
    ArithmeticError where a value leaves the range, or after too many steps"""
    n = H.shape[0]
    Q = np.eye(n, dtype=np.complex128)
    for k in range(n - 2):
        x = np.array(H[k + 1:, k])
        if not np.any(x[1:]):
            continue
        a = float(np.sqrt(np.sum(np.abs(x) ** 2)))
        x0 = complex(x[0])
        x[0] = x0 + (x0 / abs(x0) if x0 != 0 else 1.0) * a
        v = x / float(np.sqrt(np.sum(np.abs(x) ** 2)))
        vh = np.conj(v)
        H[k + 1:, :] = H[k + 1:, :] - 2.0 * np.outer(v, vh @ H[k + 1:, :])
        H[:, k + 1:] = H[:, k + 1:] - 2.0 * np.outer(H[:, k + 1:] @ v, vh)
        Q[:, k + 1:] = Q[:, k + 1:] - 2.0 * np.outer(Q[:, k + 1:] @ v, vh)
        H[k + 2:, k] = 0
    if not np.all(np.isfinite(H)):
        raise OverflowError
    hi = n - 1
    its = total = 0
    small = 2.0 ** -1022 * n / _EPS
    while hi > 0:
        l = hi
        while l > 0:
            if _negligible(H, l, small):
                H[l, l - 1] = 0
                break
            l -= 1
        if l == hi:
            hi -= 1
            its = 0
            continue
        its += 1
        total += 1
        if total > 30 * n * 10:
            raise ArithmeticError
        d = complex(H[hi, hi])
        if its % 10 == 0:
            mu = d + 0.75 * abs(complex(H[hi, hi - 1]))
        else:
            a, b, c = complex(H[hi - 1, hi - 1]), complex(H[hi - 1, hi]), complex(H[hi, hi - 1])
            hm = (a - d) / 2
            r = _cmath.sqrt(hm * hm + b * c)
            m1, m2 = d + hm + r, d + hm - r
            mu = m1 if abs(m1 - d) <= abs(m2 - d) else m2
        if not _cmath.isfinite(mu):
            raise OverflowError
        x, y = complex(H[l, l]) - mu, complex(H[l + 1, l])
        for k in range(l, hi):
            if k > l:
                x, y = complex(H[k, k - 1]), complex(H[k + 1, k - 1])
            c, s, r = _givens(x, y)
            if k > l:
                H[k, k - 1] = r
                H[k + 1, k - 1] = 0
            _rot_rows(H, k, c, s, k)
            _rot_cols(H, k, c, s, min(k + 2, hi) + 1)
            _rot_cols(Q, k, c, s)
    if not np.all(np.isfinite(H)):
        raise OverflowError
    return Q, np.triu(H)


def _swap(T, Q, k):
    """T's diagonal entries k and k+1 exchanged by a unitary similarity, accumulated in Q"""
    t11, t22 = complex(T[k, k]), complex(T[k + 1, k + 1])
    c, s, _ = _givens(T[k, k + 1], t22 - t11)
    _rot_rows(T, k, c, s, k)
    _rot_cols(T, k, c, s, k + 2)
    _rot_cols(Q, k, c, s)
    T[k + 1, k] = 0
    T[k, k], T[k + 1, k + 1] = t22, t11


def _blocks(T, Q, close):
    """T's eigenvalues grouped (two in a group when close(a, b) says so, and transitively), the groups made
    contiguous along T's diagonal by swaps accumulated in Q (made when it is None and a swap is needed);
    (the blocks' index ranges, Q)"""
    n = T.shape[0]
    lam = [complex(z) for z in np.diag(T)]
    grp = list(range(n))
    def find(i):
        while grp[i] != i:
            grp[i] = grp[grp[i]]
            i = grp[i]
        return i
    for i in range(n):
        for j in range(i + 1, n):
            if close(lam[i], lam[j]):
                a, b = find(i), find(j)
                if a != b:
                    grp[max(a, b)] = min(a, b)
    g = [find(i) for i in range(n)]
    # (each group at its members' mean position, so that few swaps are needed)
    pos = {}
    for i, r in enumerate(g):
        pos.setdefault(r, []).append(i)
    rank = {r: k for k, r in enumerate(sorted(pos, key=lambda r: (sum(pos[r]) / len(pos[r]), r)))}
    key = [rank[r] for r in g]
    changed = True
    while changed:
        changed = False
        for k in range(n - 1):
            if key[k] > key[k + 1]:
                if Q is None:
                    Q = np.eye(n, dtype=np.complex128)
                _swap(T, Q, k)
                key[k], key[k + 1] = key[k + 1], key[k]
                changed = True
    out = []
    i = 0
    while i < n:
        j = i + 1
        while j < n and key[j] == key[i]:
            j += 1
        out.append((i, j))
        i = j
    return out, Q


def _taylor(Tb, deriv, tol, maxterms):
    """f of an atomic block by f's Taylor series at the mean s of its eigenvalues, the sum of
    f^(k)(s) (Tb - s)^k / k! (deriv(s, k) is f^(k)(s)), exact when a power of Tb - s is zero, else
    stopped by Davies and Higham's test (2003): after at least m - 1 terms (m the block's size), the
    last term at most tol |F| and mu max_{0<=r<m} omega_{k+1+r} / r! |(Tb - s)^(k+1)/(k+1)!| <= tol |F|
    too, omega_j = max |f^(j)| over the block's eigenvalues, mu = |(I - |N|)^-1 e| (N the strictly
    upper triangular part of Tb): a bound on the series' remainder, so zero derivatives (a polynomial f)
    do not end it early; (F, whether the series converged). A series whose terms grew far beyond the sum
    (cancellation: eps times the largest term above sqrt(eps) times the sum, as for a block whose eigenvalues
    are far apart) does not count as converged: its sum has lost its digits"""
    m = Tb.shape[0]
    lam = np.array(np.diag(Tb))
    s = complex(np.sum(lam)) / m
    I = np.eye(m, dtype=np.complex128)
    M = Tb - s * I
    F = complex(deriv(s, 0)) * I
    # (mu: (I - |N|) y = e by back substitution, y >= 1)
    N = np.abs(np.triu(Tb, 1))
    y = np.ones(m)
    with np.errstate(all="ignore"):
        for i in range(m - 2, -1, -1):
            y[i] = 1.0 + float(np.dot(N[i, i + 1:], y[i + 1:]))
    mu = float(np.max(y))
    omega = {}
    def om(j):
        if j not in omega:
            omega[j] = float(np.max(np.abs(np.asarray(deriv(lam, j), dtype=np.complex128))))
        return omega[j]
    P = I
    big = [_norm1(F)]

    def done(F, conv):
        return F, conv and _EPS * big[0] <= _math.sqrt(_EPS) * max(_norm1(F), _math.ldexp(1.0, -1000))
    for k in range(1, maxterms + 1):
        P = P @ M / k
        if not np.any(P):
            return done(F, True)
        term = complex(deriv(s, k)) * P
        big[0] = max(big[0], _norm1(term))
        F = F + term
        if not np.all(np.isfinite(F)):
            return done(F, True)
        nF = _norm1(F)
        if k >= m - 1 and _norm1(term) <= tol * nF:
            Pn = P @ M / (k + 1)
            if not np.any(Pn):
                return done(F, True)
            d, fact = 0.0, 1.0
            for r in range(m):
                if r:
                    fact *= r
                d = max(d, om(k + 1 + r) / fact)
            if d == 0 or mu * d * _norm1(Pn) <= tol * nF:
                return done(F, True)
    return done(F, False)


def _trisolve(U, b):
    """U \\ b for an upper triangular U, by back substitution"""
    p = U.shape[0]
    x = np.zeros(p, dtype=np.complex128)
    for i in range(p - 1, -1, -1):
        x[i] = (b[i] - np.dot(U[i, i + 1:], x[i + 1:])) / U[i, i]
    return x


def _diag_idx(n, d):
    """the rows i and columns j = i + d of T's d-th superdiagonal, and for d > 1 the indices i < k < j
    between them (as index arrays, one row per entry)"""
    i = np.arange(n - d)
    j = i + d
    K = i.reshape((-1, 1)) + np.arange(1, d).reshape((1, -1)) if d > 1 else None
    return i, j, K


def _sylvester_adj(A, B, C):
    """Y with A^H Y - Y B^H = C, the adjoint of X -> A X - X B, for upper triangular A and B: A^H and B^H are
    lower triangular, so the columns go from the last, and L y = r for a lower triangular L is
    L[::-1, ::-1] y[::-1] = r[::-1], an upper triangular solve (Codex round 5 on #16548: a lower triangular
    matrix was passed to the upper triangular solve)"""
    m, k = A.shape[0], B.shape[0]
    Ah, Bh = np.conj(A.T), np.conj(B.T)
    I = np.eye(m, dtype=np.complex128)
    Y = np.zeros(C.shape, dtype=np.complex128)
    for c in range(k - 1, -1, -1):
        rhs = C[:, c] + Y[:, c + 1:] @ Bh[c + 1:, c]
        Y[:, c] = _trisolve((Ah - Bh[c, c] * I)[::-1, ::-1], rhs[::-1])[::-1]
    return Y


def _sylvester_inv_sep(A, B, sylv):
    """1/sep(T_ii, T_jj), sep the smallest singular value of K: X -> T_ii X - X T_jj. Exactly, from the
    Kronecker matrix of K, when the blocks are small (m k <= 256); otherwise by alternating iteration with K^-1
    (sylv) and its adjoint (A^H Y - Y B^H = C), which finds the largest singular value of a non-normal K^-1
    where plain power iteration does not; inf when a solve overflows"""
    m, k = A.shape[0], B.shape[0]
    if m * k <= 256:
        K = np.kron(np.eye(k), A) - np.kron(B.T, np.eye(m))
        # (by the real embedding [Re -Im; Im Re], whose singular values are K's, each twice: the engine's numpy
        # has no complex SVD)
        Kr, Ki = np.real(K), np.imag(K)
        E = np.concatenate([np.concatenate([Kr, -Ki], axis=1), np.concatenate([Ki, Kr], axis=1)], axis=0)
        s = np.linalg.svd(E, compute_uv=False)
        smin = float(s[-1]) if s.size else 0.0
        return _math.inf if smin == 0 else 1.0 / smin
    C = np.ones((m, k), dtype=np.complex128) + 1j * np.arange(m * k).reshape((m, k)) / (m * k)
    C = C / np.linalg.norm(C)
    g = 0.0
    for _ in range(6):
        Z = _sylvester_adj(A, B, sylv(C))
        g = float(np.linalg.norm(Z))
        if not np.isfinite(g):
            return _math.inf
        if g == 0:
            return 0.0
        C = Z / g
    return _math.sqrt(g)


# (the floor of the relative error scale: an absolute floor of 1 hid an exp(-x) result of size e^-22 that was
# 117% off with flag 0, Codex round 6 on #16548)
_TINY = _math.ldexp(1.0, -1000)


def _scalar_parlett(T, fd):
    """f(T) for an upper triangular T of distinct eigenvalues, f(t_ii) = fd, by Parlett's recurrence, a
    superdiagonal at a time, F_ij = (T_ij (F_jj - F_ii) + sum_k (T_ik F_kj - F_ik T_kj)) / (T_jj - T_ii); and the
    largest entry of a first-order forward error bound carried through it entrywise, as the block recurrence's"""
    n = T.shape[0]
    idx = np.arange(n)
    F = np.zeros((n, n), dtype=np.complex128)
    F[idx, idx] = fd
    aT = np.abs(T)
    aF = np.zeros((n, n))
    aF[idx, idx] = np.abs(fd)
    E = np.zeros((n, n))
    E[idx, idx] = _EPS * aF[idx, idx]
    for d in range(1, n):
        i, j, K = _diag_idx(n, d)
        # (a zero T entry contributing exactly 0, also against an infinite f value: log(0))
        t = T[i, j]
        num = np.where(t == 0, 0j, t * (F[j, j] - F[i, i]))
        terms = aT[i, j] * (aF[i, i] + aF[j, j])
        prop = aT[i, j] * (E[i, i] + E[j, j])
        if K is not None:
            ii, jj = i.reshape((-1, 1)), j.reshape((-1, 1))
            a, b = T[ii, K], T[K, jj]
            num = num + np.sum(np.where(a == 0, 0j, a * F[K, jj]) - np.where(b == 0, 0j, F[ii, K] * b), axis=1)
            terms = terms + np.sum(aT[ii, K] * aF[K, jj] + aF[ii, K] * aT[K, jj], axis=1)
            prop = prop + np.sum(aT[ii, K] * E[K, jj] + E[ii, K] * aT[K, jj], axis=1)
        gap = T[j, j] - T[i, i]
        F[i, j] = num / gap
        aF[i, j] = np.abs(F[i, j])
        E[i, j] = (prop + _EPS * terms) / np.abs(gap) + _EPS * aF[i, j]
    return F, (float(np.max(np.triu(E, 1))) if n > 1 else 0.0)


def _jet_agree(lam, deriv, maxterms):
    """whether f's Taylor series at the mean s of a block's m eigenvalues lam has f's own derivatives of orders
    0..m+1 at each of them, each to rounding (64 eps of that order's values and series sum, plus a floor); catches a
    callback analytic only on each side of a point in the block where the eigenvalues are too close for divided
    differences to (#16548)"""
    m = lam.shape[0]
    s = complex(np.sum(lam)) / m
    h = lam - s
    # (equal eigenvalues: the series is evaluated at s itself, f's own derivatives, so nothing to check)
    r0 = float(np.max(np.abs(h))) if m else 0.0
    if not r0 > 0:
        return True
    # (orders 0..m+1 at every eigenvalue: f(A) uses those below each multiplicity, but a mismatch inside
    # sqrt(eps) at one order can be amplified by close eigenvalues and show only at a higher one, x^2 + x^5 for
    # x > 0 on a double eigenvalue at 0.001, #16548)
    K = m + 1
    at_l, at_s = {}, {}

    def dl(j):
        if j not in at_l:
            at_l[j] = np.asarray(deriv(np.array(lam), j), dtype=np.complex128).reshape(-1)
        return at_l[j]

    def ds(j):
        if j not in at_s:
            at_s[j] = complex(deriv(s, j))
        return at_s[j]
    with np.errstate(all="ignore"):
        # (each order's floor: 8 eps times the largest |f^(j)|, j = k-1..k+1, so that a callback's own rounding,
        # cos(pi/2) for f'(0), is not a mismatch; not scaled by r^(j-k), which hid a branch's x^6 term, #16548)
        mags = [float(np.max(np.abs(dl(j)))) for j in range(K + 2)]
        for k in range(K + 1):
            fk = dl(k)
            pk = np.zeros(m, dtype=np.complex128)
            ak = np.zeros(m)
            pw = np.ones(m, dtype=np.complex128)
            for j in range(k, k + maxterms):
                if j > k:
                    pw = pw * h / (j - k)
                t = ds(j) * pw
                pk = pk + t
                ak = ak + np.abs(t)
                # (done when this term and a remainder bound are below eps of the sum, so that zero derivatives
                # at s don't end it early)
                if j >= k + m - 1 and not np.any(np.abs(t) > _EPS * np.abs(pk)):
                    w = max(float(np.max(np.abs(dl(j + 1)))), abs(ds(j + 1)))
                    # (r^n / n! in logarithms: n! overflows a float)
                    q = j + 1 - k
                    lg = q * _math.log(r0) - _math.lgamma(q + 1)
                    rem = w * (_math.exp(lg) if lg < 700 else _math.inf) if w > 0 else (0.0 if w == 0 else _math.nan)
                    if rem <= _EPS * max(float(np.max(np.abs(pk))), _TINY):
                        break
            # (what can't be computed can't be checked: flagged)
            if not (np.all(np.isfinite(fk)) and np.all(np.isfinite(pk))):
                return False
            # (the series and the callback can differ only by rounding: 64 eps of the larger of the order's values and
            # the series' absolute sum, plus the floor; sqrt(eps) let a relative 1e-9 jump between branches through,
            # which close eigenvalues amplified to an entry of -1 for 0, #16548)
            sc = max(float(np.max(np.abs(fk))), float(np.max(np.abs(pk))), float(np.max(ak)), _TINY)
            floor = 8 * _EPS * max([mags[j] for j in (k - 1, k, k + 1) if 0 <= j < len(mags) and _math.isfinite(mags[j])] or [0.0])
            if not (float(np.max(np.abs(pk - fk))) <= 64 * _EPS * sc + floor):
                return False
    return True


def _dd_agree(lam, p, f):
    """whether a Taylor block's values p at its eigenvalues lam give f's first divided differences: for each
    pair of distinct eigenvalues, |dp - df| <= sqrt(eps) |df| + 8 eps (|p_i| + |p_j| + |f_i| + |f_j|) / |l_i - l_j|
    (the second term the rounding of the two quotients, so that analytic f on very close eigenvalues passes)"""
    m = lam.shape[0]
    with np.errstate(all="ignore"):
        for i in range(m):
            for j in range(i + 1, m):
                h = lam[j] - lam[i]
                if h == 0:
                    continue
                df = (f[j] - f[i]) / h
                dp = (p[j] - p[i]) / h
                slack = _math.sqrt(_EPS) * abs(df) + 8 * _EPS * (abs(p[i]) + abs(p[j]) + abs(f[i]) + abs(f[j])) / abs(h)
                if not (abs(dp - df) <= slack):
                    return False
    return True


def _parlett(T, deriv, close, tol, maxterms, Q=None):
    """f(T) for an upper triangular T by the Schur-Parlett method (Davies and Higham, 2003): close
    eigenvalues grouped into atomic blocks, contiguous along the diagonal (by swaps, accumulated in Q),
    f of each block by its Taylor series, the diagonal f(t_ii) by f itself, then the blocks above the
    diagonal by the block Parlett recurrence, a Sylvester equation each.  T is reordered in place;
    returns (F, Q, whether every Taylor series converged, whether the recurrence's first-order forward error
    bound is within sqrt(eps)), Q None when no swap was needed.  The bound is pessimistic (strongly coupled
    matrices exceed it with every digit right), so a result over it is only a suspect for _parlett_checked"""
    n = T.shape[0]
    blocks, Q = _blocks(T, Q, close)
    F = np.zeros((n, n), dtype=np.complex128)
    ok = True
    # (the diagonal f(t_ii) directly, also in the blocks, where the series sums it with rounding errors)
    idx = np.arange(n)
    fd = np.asarray(deriv(np.array(T[idx, idx]), 0), dtype=np.complex128).reshape(-1)
    for (i0, i1) in blocks:
        # (a diagonal block's f is its diagonal f(t_ii), set below: no derivatives, so that a callback of
        # one input serves diag([1 1.01]))
        if i1 - i0 > 1 and np.any(np.triu(T[i0:i1, i0:i1], 1)):
            Fb, conv = _taylor(np.array(T[i0:i1, i0:i1]), deriv, tol, maxterms)
            F[i0:i1, i0:i1] = Fb
            ok = ok and conv
            # (the series assumes f analytic across the block; a callback that isn't, sign(real(x)) across 0,
            # is caught by divided differences and derivatives at the eigenvalues, and flagged; #16548)
            lb = np.array(np.diag(T[i0:i1, i0:i1]))
            if np.all(np.isfinite(fd[i0:i1])) and not (_dd_agree(lb, np.diag(Fb), fd[i0:i1]) and _jet_agree(lb, deriv, maxterms)):
                ok = False
    F[idx, idx] = fd
    nb = len(blocks)
    with np.errstate(all="ignore"):
        if nb == n:
            # (every block 1-by-1: Parlett's scalar recurrence, with the same error bound)
            F, worst = _scalar_parlett(T, F[idx, idx])
            top = float(np.max(np.abs(F))) if n else 0.0
            return F, Q, ok, not (n > 1 and _math.isfinite(top) and not (worst <= _math.sqrt(_EPS) * max(top, _TINY)))
        err = {}
        for b in range(nb):
            (i0, i1) = blocks[b]
            err[(b, b)] = _EPS * (i1 - i0) * float(np.linalg.norm(F[i0:i1, i0:i1]))
        for d in range(1, nb):
            for b in range(nb - d):
                (i0, i1), (j0, j1) = blocks[b], blocks[b + d]
                rhs = F[i0:i1, i0:i1] @ T[i0:i1, j0:j1] - T[i0:i1, j0:j1] @ F[j0:j1, j0:j1]
                if j0 > i1:
                    rhs = rhs + F[i0:i1, i1:j0] @ T[i1:j0, j0:j1] - T[i0:i1, i1:j0] @ F[i1:j0, j0:j1]
                # (T_ii X - X T_jj = rhs, a column of X at a time)
                A = np.array(T[i0:i1, i0:i1])
                B = np.array(T[j0:j1, j0:j1])
                I = np.eye(i1 - i0, dtype=np.complex128)

                def sylv(C):
                    X = np.zeros(C.shape, dtype=np.complex128)
                    for c in range(j1 - j0):
                        X[:, c] = _trisolve(A - B[c, c] * I, C[:, c] + X[:, :c] @ B[:c, c])
                    return X
                X = sylv(rhs)
                F[i0:i1, j0:j1] = X
                # (a first-order forward error bound carried through the recurrence: each block's own rounding
                # plus the errors of the blocks it is made of, over sep, so that compounding errors are seen)
                nrm = lambda M: float(np.linalg.norm(M))
                Tij = nrm(T[i0:i1, j0:j1])
                terms = nrm(F[i0:i1, i0:i1]) * Tij + Tij * nrm(F[j0:j1, j0:j1])
                prop = Tij * (err[(b, b)] + err[(b + d, b + d)])
                for c in range(b + 1, b + d):
                    (k0, k1) = blocks[c]
                    terms += nrm(F[i0:i1, k0:k1]) * nrm(T[k0:k1, j0:j1]) + nrm(T[i0:i1, k0:k1]) * nrm(F[k0:k1, j0:j1])
                    prop += err[(b, c)] * nrm(T[k0:k1, j0:j1]) + nrm(T[i0:i1, k0:k1]) * err[(c, b + d)]
                inv_sep = _sylvester_inv_sep(A, B, sylv)
                err[(b, b + d)] = inv_sep * (_EPS * terms + prop) + _EPS * nrm(X)
    trusted = True
    if nb < n and len(blocks) > 1:
        diag = max(float(np.linalg.norm(F[i0:i1, i0:i1])) for (i0, i1) in blocks)
        worst = max(err[key] for key in err if key[0] != key[1])
        trusted = worst <= _math.sqrt(_EPS) * max(float(np.max(np.abs(F))), _TINY)
    return F, Q, ok, trusted


def _parlett_checked(A, deriv, tol_blk, tol_tay, maxterms):
    """f(A)'s triangular-form pieces (Q, F, Z, ok, whether every Taylor series converged) by Davies-Higham Schur-Parlett at the given TolBlk; ok is False
    (exitflag 1 and a warning) when a Taylor series did not converge or failed its checks, or the forward error
    bound is over sqrt(eps): pessimistic, so some accurate results are flagged, never a wrong one accepted.  No
    retry with a wider TolBlk (it can merge across a branch cut of f; #16548)"""
    Q, T = _triangular_form(A)
    close = lambda a, b, t=tol_blk: abs(a - b) <= t
    F, Z, ok, trusted = _parlett(np.array(T), deriv, close, tol_tay, maxterms)
    return Q, F, Z, ok and trusted, ok


def _sqrtm_tri(T):
    """the principal square root of an upper triangular T: R's diagonal the square roots of T's, then
    R_ij = (T_ij - sum_k R_ik R_kj) / (R_ii + R_jj) (Bjorck and Hammarling), a superdiagonal at a time;
    a zero sum over a zero numerator (a singular T's zero roots) is 0, anything else over it Inf"""
    n = T.shape[0]
    R = np.zeros((n, n), dtype=np.complex128)
    i = np.arange(n)
    R[i, i] = np.sqrt(np.array(np.diag(T), dtype=np.complex128))
    with np.errstate(all="ignore"):
        for d in range(1, n):
            i, j, K = _diag_idx(n, d)
            num = np.array(T[i, j], dtype=np.complex128)
            if K is not None:
                num = num - np.sum(R[i.reshape((-1, 1)), K] * R[K, j.reshape((-1, 1))], axis=1)
            den = R[i, i] + R[j, j]
            zero = den == 0
            q = num / np.where(zero, 1.0, den)
            R[i, j] = np.where(zero, np.where(num == 0, 0.0, np.inf), q)
    return R


def _scaled(T, j):
    """T / 2^j, by steps that stay in range (2^j itself may not)"""
    while j > 0:
        k = min(j, 1000)
        T = T * 2.0 ** -k
        j -= k
    return T


def _expm_tri(T):
    """exp of an upper triangular T by scaling and squaring (the Taylor series of T / 2^s, squared s times),
    the diagonal and the first superdiagonal of each square recomputed from T's entries (Al-Mohy and Higham,
    2009): exp(a) on the diagonal and t exp((a+b)/2) sinh((b-a)/2) / ((b-a)/2) (for b far from a,
    t (exp(b) - exp(a)) / (b - a)), exp of the 2-by-2 [a t; 0 b], above it"""
    n = T.shape[0]
    T = np.array(T, dtype=np.complex128 if T.dtype.kind == "c" else np.float64)
    nrm = _norm1(T)
    s = max(0, int(_math.ceil(_math.log2(nrm))) + 1) if nrm > 0.5 else 0
    idx = np.arange(n)
    def fix(E, A):
        a = np.diag(A)
        E[idx, idx] = np.exp(a)
        if n > 1:
            x, y = a[:-1], a[1:]
            h = (y - x) / 2
            t = A[idx[:-1], idx[1:]]
            with np.errstate(all="ignore"):
                # (near each other, without the difference's cancellation; far apart, the plain divided
                # difference, where the sinh form's exp((a+b)/2) can underflow against an overflowing sinh)
                near = np.abs(h) <= 0.5
                hn = np.where(near & (h != 0), h, 1.0)
                sinh = _SINH if h.dtype.kind == "c" else np.sinh
                sh = np.where(h == 0, 1.0, sinh(hn) / hn)
                dd = np.where(near, np.exp((x + y) / 2) * sh, (np.exp(y) - np.exp(x)) / np.where(near, 1.0, y - x))
                E[idx[:-1], idx[1:]] = np.where(t == 0, 0.0, t * dd)
        return E
    A = _scaled(T, s)
    E = np.eye(n, dtype=T.dtype)
    term = np.eye(n, dtype=T.dtype)
    for k in range(1, 25):
        term = term @ A / k
        E = E + term
    E = fix(E, A)
    for j in range(s - 1, -1, -1):
        E = fix(_squared(E), _scaled(T, j))
    return E


def _squared(E):
    """E E, where an entry has overflowed with 0 times it 0: exp([1000 0;0 1]) is [Inf 0;0 e]"""
    with np.errstate(all="ignore"):
        P = E @ E
        if np.all(np.isfinite(P)):
            return P
        P = np.zeros(E.shape, dtype=E.dtype)
        for k in range(E.shape[0]):
            a, b = E[:, k:k + 1], E[k:k + 1, :]
            P = P + np.where((a == 0) | (b == 0), 0.0, a * b)
    return P


def _real_if(F, cplx, n):
    F = np.asarray(F)
    if not np.any(np.imag(F)):
        return np.real(F)
    if not cplx and np.max(np.abs(np.imag(F))) <= 10 * n * 2.220446049250313e-16 * max(1.0, float(np.max(np.abs(F)))):
        return np.real(F)
    return F


def _eigvals(A):
    """a real A's eigenvalues (exactly real where they are real)"""
    return np.asarray(np.linalg.eigh(A)[0] if np.array_equal(A, A.T) else np.linalg._eigvals(A))


def _neg_real(lam):
    """whether any of the eigenvalues lam is real and negative (where sqrt and log are not real)"""
    lam = np.asarray(lam, dtype=np.complex128).reshape(-1)
    return bool(np.any((np.imag(lam) == 0) & (np.real(lam) < 0)))


def _route(A):
    """how f(A) is computed: 'tri' (A triangular, or a permutation of a triangular matrix: exactly, from A itself),
    'eig' (a real A whose eigenvectors are a well-conditioned basis, or one with Inf or NaN, refused there) or
    'schur' (by the complex Schur form)"""
    if _tri_perm(A) is not None:
        return "tri"
    if A.dtype.kind != "c" and (not np.all(np.isfinite(A)) or _well_diagonalizable(A)):
        return "eig"
    if not np.all(np.isfinite(A)):
        raise _err("Input matrix must not contain Inf or NaN.")
    return "schur"


def _parts_schur(A):
    """the complex Schur form A = Q T Q^H by those of A's strongly connected parts, in an order in which A is block
    triangular in them: no part's rounding reaches the eigenvalues of another. In [0 0 1; 0 -eps 0; -1 1 -2] the double
    -1 of the first and last index leaves -eps as it is"""
    n = A.shape[0]
    if np.all(A != 0):
        return _schur(A)
    R = _reach(A)
    parts = _index_parts(R & R.T)
    if len(parts) == 1:
        return _schur(A)
    # (a part reaches more indices than any it leads to)
    parts.sort(key=lambda p: -int(np.sum(R[int(p[0])])))
    order = np.concatenate(parts)
    T = np.array(np.array(A[order])[:, order], dtype=np.complex128)
    U = np.eye(n, dtype=np.complex128)
    at = 0
    for p in parts:
        k = at + p.size
        if p.size > 1:
            q, t = _schur(np.array(T[at:k, at:k]))
            T[:at, at:k] = T[:at, at:k] @ q
            T[at:k, k:] = np.conj(q.T) @ T[at:k, k:]
            T[at:k, at:k] = t
            U[at:k, at:k] = q
        at = k
    Q = np.zeros((n, n), dtype=np.complex128)
    Q[order] = U
    return Q, T


def _triangular_form(A):
    """(Q, T) with A = Q T Q^H and T upper triangular: Q None (the identity) and T A itself for an upper
    triangular A, Q the permutation p (a tuple ('P', p)) for a permutation of one (T = A[p][:, p], _tri_perm;
    the reversal for a lower triangular A), else the complex Schur form, of each strongly connected part of A
    alone (_parts_schur); for a real A, the Schur form's eigenvalues within rounding of the real axis put on it"""
    n = A.shape[0]
    p = _tri_perm(A)
    if p is not None:
        if np.array_equal(p, np.arange(n)):
            return None, np.array(A, dtype=np.complex128)
        return ("P", p), np.array(np.array(A[p])[:, p], dtype=np.complex128)
    Q, T = _parts_schur(A)
    if A.dtype.kind != "c":
        i = np.arange(n)
        d = np.array(T[i, i])
        near = np.abs(np.imag(d)) <= 4 * n * _EPS * np.abs(d)
        T[i, i] = np.where(near, np.real(d) + 0j, d)
    return Q, T


def _back(Q, F, Z=None):
    """f(A) = Q Z f(T) Z^H Q^H from f of the reordered triangular form (Z the reordering's swaps, None if none)"""
    if Z is not None:
        F = Z @ F @ np.conj(Z.T)
    if Q is None:
        return F
    if type(Q) is tuple:
        return _unperm(F, Q[1])
    return Q @ F @ np.conj(Q.T)


def _unperm(F, p):
    """the matrix G with G[p][:, p] = F"""
    q = np.argsort(p)
    return np.array(np.array(F[q])[:, q])


def _finish_real(F, A, real):
    """F as the result for A: real when A is real and f(A) is real in exact arithmetic (real), F's imaginary
    parts then rounding errors"""
    if A.dtype.kind != "c" and real:
        return np.real(F)
    return F


def _fun_of_matrix(x, f, name, cut=False, keep=None):
    """f(A) through the eigendecomposition: V f(D) V^-1 (V orthonormal for a
    symmetric or Hermitian A); real when the result is: within rounding of real
    for a real A, unless f has a cut on the negative real axis (cut: sqrt and log)
    and an eigenvalue is on it, or keep() says f is not real (then F as computed)"""
    A = _mat(x)
    _square(A, name)
    n = A.shape[0]
    if n == 0:
        return _unmat(A)
    cplx = A.dtype.kind == "c"
    herm = np.array_equal(A, np.conj(A.T))
    if herm and not cplx:
        w, V = np.linalg.eigh(A)
        F = (V * f(w.astype(np.complex128)).reshape((1, -1))) @ V.T
    else:
        w, V = np.linalg._eig(A)
        w = np.asarray(w).astype(np.complex128)
        V = np.asarray(V).astype(np.complex128)
        if cut and np.all(np.isfinite(w)):
            parts = _parts_at_cut(A, w)
            if parts:
                F = _by_parts(A, parts, lambda P: (_mat(_fun_of_matrix(_unmat(P), f, name, cut, keep)),))[0]
                return _box(np.array(F.T))
            w = _on_side(A, w)
        F = _cdiv_right(V * f(w).reshape((1, -1)), V)
    F = np.asarray(F)
    if not cplx and cut and _neg_real(w):
        cplx = True
    if keep is not None and keep():
        return _box(np.array(F.T))
    return _box(np.array(_real_if(F, cplx, n).T))


def _as_input(F, x):
    """f(A), computed in double, in the class of the input x: single for a single A"""
    return _m._finish(_m._farr(F), "single") if _m.class_(x) == "single" else F


def sqrtm(nargout, x):
    """sqrtm(A) and [X, residual] = sqrtm(A) (lib/_matlab_numeric.sqrtm_, which documents them)"""
    if nargout > 2:
        raise _err("[X, alpha, condx] = sqrtm(A) is not supported in Sagebrush.")
    A = _mat(x)
    if A.shape[0] != A.shape[1]:
        _refuse(sqrtm_not_square(*A.shape))
    X, _ = _sqrtm(A) if A.shape[0] else (A, False)
    X = _as_input(_box(np.array(X.T)), x)
    residual = _sqrtm_residual(A, _mat(X))
    if nargout < 2:
        # (the page: no warning where the residual is asked for)
        lam, eps = _spectrum(A, x)
        if singular(lam, len(lam), eps):
            _m.warning_(*reversed(sqrtm_singular()))
        elif residual_too_large(residual, len(lam), _class_eps(x)):
            _m.warning_(*reversed(sqrtm_inaccurate(residual)))
        return X
    return [X, _as_input(residual, x)]


def _refuse(text):
    raise _err(text[1], text[0])


def _class_eps(x):
    return 2.0 ** -23 if _m.class_(x) == "single" else 2.0 ** -52


def _spectrum(A, x):
    """A's eigenvalues, and the eps singular and on_negative_axis judge them by: 0 for a (permuted) triangular A, whose
    diagonal is exact, else that of the class of x, the value A came from"""
    if _tri_perm(A) is not None:
        return np.array(np.diag(A), dtype=np.complex128), 0.0
    if A.dtype.kind == "c":
        return np.array(np.diag(_triangular_form(A)[1]), dtype=np.complex128), _class_eps(x)
    return np.asarray(_eigvals(A), dtype=np.complex128).reshape(-1), _class_eps(x)


def _sqrtm(A):
    """(A's square root, whether A is singular)"""
    if _route(A) == "eig":
        X = _mat(_fun_of_matrix(_unmat(A), np.sqrt, "sqrtm", cut=True))
        return X, bool(np.all(np.isfinite(A)) and np.any(_eigvals(A) == 0))
    Q, T = _triangular_form(A)
    lam = np.array(np.diag(T))
    parts = _parts_at_cut(A, lam)
    if parts:
        return _by_parts(A, parts, _sqrtm)
    singular = bool(np.any(lam == 0))
    def root(t):
        # (T turned by the angle t, so that no eigenvalue is at the cut; its root turned back by t / 2)
        S = T * _cmath.exp(-1j * t) if t else np.array(T)
        Z = _zeros_together(S) if singular else None
        R = _back(Q, _sqrtm_tri(S), Z)
        return R * _cmath.exp(0.5j * t) if t else R
    R, lam = _nearest(A, lam, root, lambda R: R @ R, 1e-10)
    return _finish_real(R, A, not _neg_real(lam)), singular


def _sqrtm_residual(A, X):
    """norm(A - X^2, 1) / norm(A, 1), MATLAB's residual, with A scaled by a power of 4 near its largest entry and
    X by the same power of 2 (exactly), so that X^2 and the norms stay in range: 3e200's is about eps"""
    if not A.size:
        return 0.0
    # (the largest real or imaginary part: the modulus of a finite number may overflow)
    big = float(max(np.max(np.abs(A.real)), np.max(np.abs(A.imag))))
    if big == 0 or not _math.isfinite(big):
        return 0.0 if big == 0 else float("nan")
    e = _math.frexp(big)[1] // 2
    def by(M, j):
        # (M / 2^j in steps that stay in range)
        while j:
            k = max(-1000, min(j, 1000))
            M = M * 2.0 ** -k
            j -= k
        return M
    As, Xs = by(A, 2 * e), by(X, e)
    nA = _norm1(As)
    return _norm1(As - Xs @ Xs) / nA if nA else 0.0


def _zeros_together(T):
    """T's zero eigenvalues made contiguous along its diagonal (swaps, accumulated in the returned unitary Z,
    None if none was needed), and the block of them cleaned of the swaps' rounding errors (|t_ij| <= 4 n eps
    |T|): for a semisimple zero eigenvalue that block is exactly zero, and the Bjorck-Hammarling recurrence
    then takes 0 in it (its 0/0) and divides by r_ii + r_jj != 0 everywhere else.  The principal root of
    [0 1 1; 0 2 2; 0 0 0] (A^2 = 2 A) is then A/sqrt(2), finite"""
    n = T.shape[0]
    tol = 4 * n * _EPS * _norm1(T)
    blocks, Z = _blocks(T, None, lambda a, b: a == 0 and b == 0)
    if Z is not None:
        for (i0, i1) in blocks:
            if i1 - i0 > 1 and not np.any(np.diag(T)[i0:i1]):
                Bk = np.array(T[i0:i1, i0:i1])
                T[i0:i1, i0:i1] = np.where(np.abs(Bk) <= tol, 0j, Bk)
    return Z


def _deriv_log(z, k):
    """the k-th derivative of log at z: log(z), then (-1)^(k-1) (k-1)! / z^k (in logarithms, in range)"""
    z = np.asarray(z, dtype=np.complex128)
    if k == 0:
        return np.log(z)
    with np.errstate(all="ignore"):
        return (-1.0) ** (k - 1) * np.exp(_math.lgamma(k) - k * np.log(z))


def _close_log(a, b):
    """log's grouping of eigenvalues: within 0.1 of each other, relative to their size below 1 (log's Taylor
    series at s converges within |s| of s)"""
    return abs(a - b) <= 0.1 * min(1.0, max(abs(a), abs(b)))


def _expm1(z):
    """exp(z) - 1 for a complex z, without exp(z)'s cancellation against 1 near z = 0"""
    x, y = z.real, z.imag
    return complex(_math.expm1(x) * _math.cos(y) - 2 * _math.sin(y / 2) ** 2, _math.exp(x) * _math.sin(y))


def _log_dd(a, b):
    """(log b - log a) / (b - a) for the principal log, accurate when b is near a (Higham, Functions of
    Matrices, (11.28): through atanh((b - a)/(b + a)), with the unwinding number of log b - log a); the
    plain quotient when b - a is not small against b + a (no cancellation then), also b = -a, where
    (b - a)/(b + a) is infinite: diag([-1 1]), whose (log 1 - log(-1)) / 2 is -pi i / 2"""
    if a == b:
        return 1 / a
    la, lb = _cmath.log(a), _cmath.log(b)
    if abs(a) < abs(b) / 2 or abs(b) < abs(a) / 2 or abs(b - a) >= abs(b + a):
        return (lb - la) / (b - a)
    u = _math.ceil(((lb - la).imag - _math.pi) / (2 * _math.pi))
    return (2 * _cmath.atanh((b - a) / (b + a)) + 2j * _math.pi * u) / (b - a)


def _logm_tri(T, maxsqrt):
    """log of an upper triangular T without a zero eigenvalue, by inverse scaling and squaring (after
    Al-Mohy and Higham, 2012): Bjorck-Hammarling square roots R = T^(1/2^k) until |R - I| <= 1/4 (1-norm),
    R - I's diagonal exp(log(t_ii)/2^k) - 1 directly, log(I + X)'s Taylor series times 2^k, then the
    diagonal log(t_ii) and the first superdiagonal t_ij (log t_jj - log t_ii) / (t_jj - t_ii) (_log_dd) from
    T's own entries; (L, whether at most maxsqrt square roots were needed)"""
    n = T.shape[0]
    idx = np.arange(n)
    lam = [complex(z) for z in np.diag(T)]
    I = np.eye(n, dtype=np.complex128)
    R = np.array(T, dtype=np.complex128)
    k = 0
    while _norm1(R - I) > 0.25 and k < maxsqrt:
        R = _sqrtm_tri(R)
        k += 1
    X = R - I
    X[idx, idx] = np.array([_expm1(_cmath.log(z) * 2.0 ** -k) for z in lam], dtype=np.complex128)
    L = np.zeros((n, n), dtype=np.complex128)
    P = I
    nsmall = 0
    for j in range(1, 400):
        P = P @ X
        term = P / j if j % 2 else -P / j
        L = L + term
        nsmall = nsmall + 1 if _norm1(term) <= _EPS * _norm1(L) / 4 else 0
        if nsmall >= 2 or not np.any(P):
            break
    L = L * 2.0 ** k
    L[idx, idx] = np.array([_cmath.log(z) for z in lam], dtype=np.complex128)
    for i in range(n - 1):
        t = complex(T[i, i + 1])
        L[i, i + 1] = t * _log_dd(lam[i], lam[i + 1]) if t != 0 else 0j
    return L, k < maxsqrt or _norm1(R - I) <= 0.25


def _logm(A, maxsqrt=None):
    """(log(A) by the complex Schur form A = Q T Q^H and log(T) (_logm_tri; for a singular T, whose log is
    infinite, by the Schur-Parlett method), whether it converged with at most maxsqrt square roots
    (max_square_roots by default))"""
    maxsqrt = max_square_roots(_EPS) if maxsqrt is None else maxsqrt
    Q, T = _triangular_form(A)
    lam = np.array(np.diag(T))
    parts = _parts_at_cut(A, lam)
    if parts:
        return _by_parts(A, parts, lambda P: _logm_part(P, maxsqrt), all)
    singular = np.any(lam == 0)
    oks = {}
    def log(t):
        # (log(A) = log(exp(-i t) A) + i t, with no eigenvalue at the cut)
        S = T * _cmath.exp(-1j * t) if t else np.array(T)
        if singular:
            F, Z, ok, _t = _parlett(S, _deriv_log, _close_log, _EPS, 250)
            F = _back(Q, F, Z)
        else:
            F, ok = _logm_tri(S, maxsqrt)
            F = _back(Q, F)
        F = F + 1j * t * np.eye(A.shape[0]) if t else F
        oks[id(F)] = ok, F
        return F
    F, lam = _nearest(A, lam, log, lambda F: A if singular else _mat(_m.expm_(_unmat(F))), 1e-6)
    ok = oks[id(F)][0]
    return _finish_real(F, A, not _neg_real(lam)), ok


def _logm_part(A, maxsqrt):
    """_logm for one of A's independent parts, a triangular or well-conditioned one as logm does it"""
    if _route(A) == "eig":
        return _mat(_fun_of_matrix(_unmat(A), np.log, "logm", cut=True)), True
    return _logm(A, maxsqrt)


def logm(nargout, x):
    """logm(A) and [L, exitflag] = logm(A) (lib/_matlab_numeric.logm_, which documents them)"""
    if nargout > 2:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    A = _mat(x)
    if A.shape[0] != A.shape[1]:
        _refuse(logm_not_square(*A.shape))
    n = A.shape[0]
    ok = True
    if n == 0:
        L = _unmat(A)
    elif _route(A) == "eig":
        L = _fun_of_matrix(x, np.log, "logm", cut=True)
    else:
        F, ok = _logm(A)
        L = _box(np.array(F.T))
    lam, eps = _spectrum(A, x)
    if singular(lam, n, eps):
        _m.warning_(*reversed(logm_singular()))
    elif on_negative_axis(lam, n, eps):
        _m.warning_(*reversed(logm_negative_eigenvalue()))
    if not ok and nargout < 2:
        _m.warning_(*reversed(logm_too_many_roots()))
    L = _as_input(L, x)
    return L if nargout < 2 else [L, 0.0 if ok else 1.0]


def _cmap(fn):
    """the cmath function fn on each element of z (Sagebrush's numpy has no complex sinh or cosh); a value beyond the
    largest double is infinite"""
    def one(w):
        try:
            return fn(w)
        except OverflowError:
            pass
        # (exp, sinh and cosh with a large real part, cos and sin with a large imaginary one: e^|x| cos y and
        # +-e^|x| sin y, with their signs)
        if fn in (_cmath.sin, _cmath.cos):
            # (cos z = cosh(iz), sin z = -i sinh(iz))
            r = _over(complex(-w.imag, w.real), fn is _cmath.sin)
            return complex(r.imag, -r.real) if fn is _cmath.sin else r
        return _over(w, fn is _cmath.sinh)

    def g(z):
        z = np.asarray(z, dtype=np.complex128)
        return np.array([one(complex(w)) for w in z.reshape(-1)], dtype=np.complex128).reshape(z.shape)
    return g


def _over(z, odd):
    """e^z, cosh(z) or (odd) sinh(z) where they overflow"""
    a, b = _math.cos(z.imag), _math.sin(z.imag)
    if z.real < 0:
        a, b = (-a, b) if odd else (a, -b)
    return complex(_math.copysign(_math.inf, a) if a else a, _math.copysign(_math.inf, b) if b else b)

_SIN, _COS, _SINH, _COSH = _cmap(_cmath.sin), _cmap(_cmath.cos), _cmap(_cmath.sinh), _cmap(_cmath.cosh)
_FUNM_NAMED = {
    "exp": lambda z, k: _cmap(_cmath.exp)(z),
    "sin": lambda z, k: (1, 1, -1, -1)[k % 4] * (_SIN if k % 2 == 0 else _COS)(z),
    "cos": lambda z, k: (1, -1, -1, 1)[k % 4] * (_COS if k % 2 == 0 else _SIN)(z),
    "sinh": lambda z, k: (_COSH if k % 2 else _SINH)(z),
    "cosh": lambda z, k: (_SINH if k % 2 else _COSH)(z),
    "log": _deriv_log,
}


def _takes_k(f):
    """whether the callback f takes a second input, the derivative order k (a function of one input is
    called with x alone: f itself, no derivatives)"""
    t = type(f)
    if t is _m.Handle:
        if f.target is None:
            f.target = _m.fn(f.name)
        f, t = f.target, type(f.target)
    if t is _m.Anon:
        return f.n >= 2
    if t is _m.Function:
        return bool(f.varargin) or f.nin >= 2
    return False


def _text_of(f):
    """the text of a function handle, for a message"""
    return f.text if type(f) is _m.Anon else "@" + f.name if type(f) is _m.Handle else "the function"


_FUNM_OPTS = ("TolBlk", "TolTay", "MaxTerms", "MaxSqrt", "Ord", "Display")


def funm(nargout, x, f, options=None):
    """funm(A, fun), funm(A, fun, options) and [F, exitflag] = funm(...) (lib/_matlab_numeric.funm_, which
    documents them)"""
    if nargout > 2:
        raise _err("[F, exitflag, output] = funm(...) is not supported in Sagebrush.")
    A = _mat(x)
    if A.shape[0] != A.shape[1]:
        _refuse(funm_not_square(*A.shape))
    tol_blk, tol_tay, maxterms, maxsqrt = 0.1, _EPS, 250, 100
    if options is not None:
        if type(options) is not _m.Struct:
            raise _err("funm: OPTIONS must be a structure.")
        d = options.a[0] if options.a else {}
        for k in d:
            if k not in _FUNM_OPTS:
                raise _err("funm: unknown option '%s'." % k)
        if "Ord" in d and _m._numel(d["Ord"]):
            raise _err("funm: the Ord option is not supported in Sagebrush.")
        if "TolBlk" in d and _m._numel(d["TolBlk"]):
            tol_blk = _m._real_scalar(d["TolBlk"], "TolBlk")
        if "TolTay" in d and _m._numel(d["TolTay"]):
            tol_tay = _m._real_scalar(d["TolTay"], "TolTay")
        if "MaxTerms" in d and _m._numel(d["MaxTerms"]):
            maxterms = int(_m._real_scalar(d["MaxTerms"], "MaxTerms"))
        if "MaxSqrt" in d and _m._numel(d["MaxSqrt"]):
            maxsqrt = int(_m._real_scalar(d["MaxSqrt"], "MaxSqrt"))
    name = None
    if type(f) is _m.Handle:
        # (the function the handle calls, resolved as a call resolves it: a
        # local function named exp is not the built-in exp)
        if f.target is None:
            f.target = _m.fn(f.name)
        if f.target is _m._B.get(f.name):
            name = f.name
    if name == "sqrt":
        r = sqrtm(1, x)
        return r if nargout < 2 else [r, 0.0]
    n = A.shape[0]
    nonreal = [False]
    if name in _FUNM_NAMED:
        deriv = _FUNM_NAMED[name]
        real_f = name != "log"
    else:
        takes_k = _takes_k(f)
        real_f = False
        # (whether f gave a value with a nonzero imaginary part at real points: f is then not real, and f(A)'s
        # imaginary part is kept however small, @(x, k) 1e-20i*exp(x))
        def deriv(z, k):
            z = np.asarray(z, dtype=np.complex128)
            if k and not takes_k:
                _refuse(funm_no_derivatives(_text_of(f), k))
            xs = z.reshape((-1, 1))
            real_x = not np.any(np.imag(xs))
            xv = np.real(xs) if real_x else xs
            args = [_box(np.array(xv.T))] + ([float(k)] if takes_k else [])
            r = _arr(_m._call(f, args)).reshape(-1).astype(np.complex128)
            if r.size != z.size:
                raise _err("funm: the function must return an array the size of its input.")
            if real_x and np.any(np.imag(r)):
                nonreal[0] = True
            return r.reshape(z.shape)
    if n == 0:
        F = _as_input(_unmat(A), x)
        return F if nargout < 2 else [F, 0.0]
    ok = series = True
    i = np.arange(n)
    d = np.array(A[i, i])
    if (n > 1 or real_f) and name != "exp" and np.all(np.isfinite(d)) and np.count_nonzero(A) == np.count_nonzero(d):
        # (a diagonal matrix: f of each entry and zeros beside them, also where f overflows; exp by expm)
        if real_f and A.dtype.kind != "c":
            with np.errstate(all="ignore"):
                v = getattr(np, name)(d)
        else:
            v = np.asarray(deriv(d.astype(np.complex128), 0), dtype=np.complex128).reshape(-1)
        F = np.zeros((n, n), dtype=np.complex128)
        F[i, i] = v
        if not np.any(np.imag(v)):
            F = np.real(F)
        F = _as_input(_box(np.array(F.T)), x)
        return F if nargout < 2 else [F, 0.0]
    route = _route(A)
    if route == "eig":
        if name in _FUNM_NAMED:
            g = lambda w: np.asarray(deriv(w, 0), dtype=np.complex128).reshape(-1)
        else:
            def g(w):
                return deriv(np.asarray(w).reshape((1, -1)), 0).reshape(-1)
        F = _fun_of_matrix(x, g, "funm", cut=name == "log", keep=None if name in _FUNM_NAMED else lambda: nonreal[0])
    elif name == "exp":
        F = _m.expm_(x)
    elif name == "log":
        Fm, ok = _logm(A, maxsqrt)
        F = _box(np.array(np.asarray(Fm).T))
    else:
        Q, Fm, Z, ok, series = _parlett_checked(A, deriv, tol_blk, tol_tay, maxterms)
        Fm = _back(Q, Fm, Z)
        if real_f:
            Fm = _finish_real(Fm, A, True)
        elif not nonreal[0]:
            Fm = _real_if(Fm, A.dtype.kind == "c", n)
        F = _box(np.array(np.asarray(Fm).T))
    if not ok and nargout < 2:
        if name == "log":
            _m.warning_(*reversed(funm_too_many_roots(maxsqrt)))
        elif series:
            _m.warning_("funm may have lost digits: eigenvalues of A lie just over TolBlk apart, which makes a step of the "
                        "block method ill-conditioned; a larger TolBlk in the options may help.", "Sagebrush:funm:closeBlocks")
        else:
            _m.warning_(*reversed(funm_taylor_not_converged(maxterms)))
    F = _as_input(F, x)
    return F if nargout < 2 else [F, 0.0 if ok else 1.0]


# ---- A^p for a p that is not a whole number, and the branch cut it shares with sqrtm and logm (lib/_matlab.py's mpower)

def _evened(A):
    """(D^-1 A D, d) for the diagonal D of powers 2^d that evens out the sizes of A's rows and columns (LAPACK's
    balancing, which eig starts with): the same eigenvalues, and [-1 1e8;-1e-8 -1] is no longer far from its rounding"""
    n = A.shape[0]
    A = np.array(A)
    out = 1.0 - np.eye(n)
    powers = np.zeros(n)
    top = 1.7976931348623157e308
    for _ in range(40):
        with np.errstate(over="ignore"):
            size = np.minimum(np.abs(A), top) * out
            c, r = np.minimum(np.sum(size, axis=0), top), np.minimum(np.sum(size, axis=1), top)
        # (the difference of the logarithms: the quotient may overflow)
        d = np.where((c > 0) & (r > 0), np.round((np.log2(np.where(r > 0, r, 1.0)) - np.log2(np.where(c > 0, c, 1.0))) / 2), 0.0)
        if not np.any(d):
            break
        # (one row and column at a time: the largest)
        k = int(np.argmax(np.abs(d)))
        e = max(-1000, min(1000, int(d[k])))
        A[:, k] = A[:, k] * 2.0 ** e
        A[k, :] = A[k, :] * 2.0 ** -e
        powers[k] += e
    return A, powers


def _wnorm(m, e):
    """arrays (m, e) of numbers m * 2^e, the whole numbers e (kept as floats) without bounds: m brought to a size of 1
    to 2, and a zero to an e below every other's. m may be complex; it must be finite"""
    a = np.maximum(np.abs(m.real), np.abs(m.imag)) if m.dtype.kind == "c" else np.abs(m)
    k = np.floor(np.log2(np.where(a > 0, a, 1.0)))
    h = np.floor(k / 2)
    return m * 2.0 ** -h * 2.0 ** (h - k), np.where(a > 0, e + k, -1e9)


def _wadd(a, b):
    """the sum of two arrays of _wnorm's"""
    e = np.maximum(a[1], b[1])
    return _wnorm(a[0] * 2.0 ** np.maximum(a[1] - e, -1000.0) + b[0] * 2.0 ** np.maximum(b[1] - e, -1000.0), e)


def _wfloat(a, shift=0.0):
    """an array of _wnorm's times 2^shift as doubles: Inf and 0 for what is out of their range"""
    m, e = a[0], np.clip(a[1] + shift, -2100.0, 2100.0)
    h = np.floor(e / 2)
    if m.dtype.kind == "c":
        return _m._cplx(_wfloat((m.real, a[1]), shift), _wfloat((m.imag, a[1]), shift))
    with np.errstate(all="ignore"):
        return np.where(m == 0, 0.0, m * 2.0 ** h * 2.0 ** (e - h))


def _wmatmul(a, b):
    """the matrix product of two arrays of _wnorm's: the products of their entries of about one size each, by the
    usual one"""
    w, r = 400.0, None

    def parts(m, e):
        c = np.where(m == 0, _math.nan, np.round(e / w))
        return [(t, np.where(c == t, m * 2.0 ** np.where(c == t, e - t * w, 0.0), 0.0)) for t in np.unique(c[m != 0]).tolist()]
    right = parts(*b)
    for s, x in parts(*a):
        for t, y in right:
            p = x @ y
            p = _wnorm(p, np.full(p.shape, (s + t) * w))
            r = p if r is None else _wadd(r, p)
    return _wnorm(np.zeros((a[0].shape[0], b[0].shape[1])), 0.0) if r is None else r


def _expm_wide(A, d, s):
    """exp(A) by expm_'s series and s squarings of D^-1 A D, D = diag(2^d), in numbers whose exponents have no
    bounds: each entry of the result that a double can hold is right though another, or it before D's factors are
    undone, is not"""
    if A.dtype.kind == "c":
        n = A.shape[0]
        F = _expm_wide(_m._realified(A), np.concatenate([d, d]), s)
        return _m._cplx(F[:n, :n], F[n:, :n])
    n = A.shape[0]
    u = d.reshape((-1, 1)) - d.reshape((1, -1))
    one = _wnorm(np.eye(n), np.zeros((n, n)))
    B = _wnorm(np.array(A, dtype=np.float64), np.zeros((n, n)))
    B = (B[0], np.where(B[0] == 0, B[1], B[1] - u - s))
    E, term = one, one
    for k in range(1, 25):
        term = _wmatmul(term, B)
        term = _wnorm(term[0] / k, term[1])
        E = _wadd(E, term)
    for _ in range(s):
        E = _wmatmul(E, E)
    return _wfloat(E, u)


def _reach(M):
    """whether index j can be reached from i by M's nonzero entries, for all i and j"""
    R = np.array(M != 0, dtype=np.float64) + np.eye(M.shape[0])
    while True:
        S = np.array(R @ R > 0, dtype=np.float64)
        if np.array_equal(S, R > 0):
            return S > 0
        R = S


def _index_parts(same):
    """the classes of an equivalence relation on indices, given as a boolean matrix"""
    left, parts = np.ones(same.shape[0], dtype=bool), []
    for i in range(same.shape[0]):
        if left[i]:
            parts.append(np.nonzero(same[i])[0])
            left[parts[-1]] = False
    return parts


def _apart(A):
    """the index sets of A's independent parts (A is block diagonal in them, up to the order), or None if it is one
    or no entry is above 8 in size"""
    if float(np.max(np.abs(A))) <= 8:
        return None
    near = [np.nonzero(r)[0].tolist() for r in np.logical_or(A != 0, A.T != 0)]
    left, parts = set(range(len(near))), []
    while left:
        i = min(left)
        left.discard(i)
        part, k = [i], 0
        while k < len(part):
            for j in near[part[k]]:
                if j in left:
                    left.discard(j)
                    part.append(j)
            k += 1
        parts.append(np.array(sorted(part), dtype=np.int64))
    return parts if len(parts) > 1 else None


def _parts_at_cut(A, w):
    """the index sets of A's independent parts (A is block diagonal in them, up to the order), where an eigenvalue w in
    the third quadrant makes the branch cut matter, and None if A is one part or triangular: f is then taken of each
    alone, so that a double eigenvalue of one doesn't blur another's"""
    if not np.any((w.real < 0) & (w.imag < 0)) or _tri_perm(A) is not None:
        return None
    parts = _index_parts(_reach(np.abs(A) + np.abs(A.T)))
    return parts if len(parts) > 1 else None


def _by_parts(A, parts, f, join=any):
    """f(A)'s tuple from those of A's independent parts: the matrix put together, the flags joined"""
    got = [f(np.array(A[p][:, p])) for p in parts]
    F = np.zeros(A.shape, dtype=np.complex128 if any(g[0].dtype.kind == "c" for g in got) else np.float64)
    for p, g in zip(parts, got):
        for a, i in enumerate(p):
            F[int(i), p] = g[0][a]
    return (F,) + tuple(join(g[k] for g in got) for k in range(1, len(got[0])))


def _on_side(A, w):
    """the eigenvalues w of a diagonalizable A with those on the negative axis put on it (_cut_turn)"""
    try:
        return _cut_turn(A, w)[0]
    except _m.MatlabError:
        return _cut_turn(A, w, True)[0]


def _nearest(A, w, f, back, enough):
    """(f(t), the eigenvalues) for the turn of the cut (_cut_turn) with which f(t) gives A back within enough, relative
    to A's largest entry: with each eigenvalue judged by itself; else with all on the axis that some matrix within
    rounding of A has there, as a pair coupled to a double eigenvalue next to it has no value of f this precision
    holds; else without a turn; the nearest if none is that near"""
    best = None
    refused = None
    for way in (False, True, None):
        try:
            lam, t = (w, 0.0) if way is None else _cut_turn(A, w, way)
        except _m.MatlabError as e:
            refused = refused or e
            continue
        if way is None and best is None:
            raise refused
        F = f(t)
        if not t and best is None:
            return F, lam
        with np.errstate(all="ignore"):
            off = float(np.max(np.abs(back(F) - A))) if np.all(np.isfinite(F)) else _math.inf
        off = off if off == off else _math.inf
        if best is None or off < best[0]:
            best = off, F, lam
        if off <= enough * float(np.max(np.abs(A))):
            break
    return best[1:]


def _from_axis(B, z, cond):
    """whether rounding may have moved the eigenvalue z of B (_evened, its size near 1) there from the real axis. A number
    is an eigenvalue of a matrix within e of B where B - x I's least singular value is at most e, however sensitive the
    eigenvalue: so for z's real part, and halfway to it (else the real part is only another eigenvalue: -1 for the pair
    -1+-0.05i beside a -1). e is 2 n eps |B|; what eig moves stays under half that.
    Beside a double -1 all numbers near it are that close, also those between it and an independent pair -1+-1e-7i: so
    not if z is further from the axis than 4 n eps |B| cond, cond its condition number, a bound eig's moves, those of defective eigenvalues too, stay under a quarter of"""
    n = B.shape[0]
    size = n * 2.220446049250313e-16 * _norm2v(B.reshape(-1))
    if abs(z.imag) > 4 * size * cond:
        return False
    return all(_m._svals(B - x * np.eye(n))[-1] <= 2 * size for x in (z.real, complex(z.real, z.imag / 2)))


def _axis_eigs(A, blur):
    """A's eigenvalues, and for each whether it is real and negative, or can't be told from such a number (_from_axis).
    Each strongly connected part of A (A is block triangular in them) is judged alone and at its own scale: its
    eigenvalues are A's, and no other part moves them. blur: A judged as a whole, and without the condition numbers, so
    that those beside a double eigenvalue count as on the axis too"""
    R = np.ones(A.shape, dtype=bool) if blur else _reach(A)
    vals, axis = [], []
    for p in _index_parts(R & R.T):
        B, _ = _evened(np.array(A[p][:, p]))
        down = _m._extreme(B, 0, 1)
        B = _m._scale2(B, down)
        v, V = np.linalg.eig(B)
        v, V = np.asarray(v).astype(np.complex128), np.asarray(V).astype(np.complex128)
        near = (v.real < 0) & (np.abs(v.imag) <= 0.1 * np.abs(v))
        cond = None
        for i in range(p.size):
            on = bool(near[i])
            if on and v[i].imag != 0:
                if blur:
                    cond = np.full(p.size, _math.inf)
                elif cond is None:
                    # (1 / |y x| for the unit left and right eigenvectors y and x; y is orthogonal to the x of the others)
                    U = np.asarray(np.linalg.eig(B.T)[1]).astype(np.complex128)
                    with np.errstate(all="ignore"):
                        cond = 1 / np.max(np.abs(U.T @ V), axis=0)
                on = _from_axis(B, complex(v[i]), float(cond[i]))
            vals.append(complex(_math.ldexp(v[i].real, -down), _math.ldexp(v[i].imag, -down)))
            axis.append(on)
    return np.array(vals), axis


def _paired(w, v):
    """for each of w, the index of its own one of v, as many numbers: the nearest two first"""
    n = w.shape[0]
    with np.errstate(all="ignore"):
        d = np.abs(w.reshape((-1, 1)) - v.reshape((1, -1))).reshape(-1)
    at, used = [None] * n, set()
    for q in np.argsort(d):
        k, i = divmod(int(q), n)
        if at[k] is None and i not in used:
            at[k] = i
            used.add(i)
            if len(used) == n:
                break
    return at


def _cut_turn(A, w, blur=False):
    """(w, t) for the branch cut of A^p, sqrtm(A) and logm(A), the negative real axis, where one of A's computed
    eigenvalues w is in the third quadrant (else (w, 0)): rounding may leave a negative eigenvalue just under the axis,
    and a double one at -4 as a pair about it, whose square roots are 2i and -2i and whose logarithms are 2 pi i apart.
    Those that can't be told from negative ones have the angle pi, as negative numbers do: w with them on the axis, and
    the angle t to turn the cut by so that it passes under all of them (0 where none is under it). Each is judged as its
    own one of the eigenvalues of _axis_eigs, whatever computed w (the Schur form's are less accurate). A triangular
    A's eigenvalues are its diagonal, as given"""
    w = np.array(w, dtype=np.complex128)
    if not np.any((w.real < 0) & (w.imag < 0)) or _tri_perm(A) is not None:
        return w, 0.0
    v, axis = _axis_eigs(A, blur)
    near = 0.0
    rest = _math.pi
    turned = False
    for k, i in enumerate(_paired(w, v)):
        z = complex(w[k])
        if axis[i]:
            w[k] = -abs(z)
            if z.imag < 0:
                near = max(near, _cmath.phase(z) + _math.pi)
            turned = True
        elif z.imag < 0:
            rest = min(rest, _cmath.phase(z) + _math.pi)
    if not turned:
        return w, 0.0
    if near >= rest:
        raise _err("Powers and logarithms of a matrix with eigenvalues this near the negative real axis are not supported in Sagebrush.")
    return w, near + min((rest - near) / 2, 0.1)


def _norm2v(x):
    return float(np.sqrt(np.sum(np.abs(x) ** 2)))


def _frac_power(A, p, top=0.0):
    """A^p for a p that is not a real integer: V diag(w.^p) inv(V), as mpower's page has it, where the eigenvectors
    are clearly independent; else, as rounding would decide that product, A^floor(p) times the rest of the power as
    exp(r log(A)), or sqrtm(A) for r = 1/2 (the same matrix, with no eigenvectors needed). A singular A without
    such eigenvectors has no power defined this way: refused, but for square roots that check. top: the largest
    singular value of the matrix A is an independent part of"""
    if A.dtype.name in ("float32", "complex64"):
        A = A.astype(np.complex128 if A.dtype.kind == "c" else np.float64)
    basis = _m._eig_basis(A)
    if A.shape[0]:
        parts = _parts_at_cut(A, np.asarray(basis[0] if basis is not None else np.linalg.eig(A)[0]).astype(np.complex128))
        if parts:
            return _by_parts(A, parts, lambda P: (_frac_power(P, p, float(_m._svals(A)[0])),))[0]
    if basis is not None:
        w, V, W = basis
        if w.shape[0]:
            w = _on_side(A, w)
        with np.errstate(all="ignore"):
            d = w ** p
        if not np.all(np.isfinite(d)):
            raise _err("This matrix power is not finite at one of the matrix's eigenvalues: not supported in Sagebrush.")
        return V @ np.diag(d) @ W
    k = _math.floor(p.real)
    r = p - k
    sv = _m._svals(A)
    singular = not sv[-1] > A.shape[0] * 2.220446049250313e-16 * sv[0]
    if singular and (r != 0.5 or k < 0):
        raise _err("This power of a singular matrix without a full set of independent eigenvectors is not supported in Sagebrush.")
    if r == 0.5:
        S, residual = sqrtm(2, _unmat(A))
        R = _mat(S)
        ok = np.all(np.isfinite(R)) and residual <= 1e-10 and np.max(np.abs(R)) ** 2 <= 1e6 * max(sv[0], top)
    else:
        L, ok = _logm(A)
        R = _mat(_m.expm_(_unmat(r * L)))
        ok = ok and np.all(np.isfinite(R))
    if not ok:
        raise _err("This power of a matrix without a full set of independent eigenvectors can't be computed accurately in Sagebrush.")
    return R if k == 0 else _mat(_m.mpower(_unmat(A), float(k))) @ R


# ---- the warnings and errors of sqrtm, logm and funm, and when they are shown
#
# Written from public sources: MathWorks' pages sqrtm [S], logm [L] and funm [F] (www.mathworks.com/help/matlab/ref/) give
# the situations, and print neither a text nor an identifier: both are Sagebrush's own, but for two identifiers, named
# where they are used. The numerical rules at the end are
# derived from the LAPACK Users' Guide [LUG] (netlib.org/lapack/lug/node93.html: a computed Schur form is that of A + E, norm(E) <= p(n) eps
# norm(A)), Deadman, Higham and Ralha 2013, section 3 [DHR] (the square root's backward error), and Al-Mohy and Higham 2012
# (when to stop taking roots). A text is finished: no printf format is applied to it. eps is that of the class.

def _num(x):
    """x in %.2g form, with NaN and Inf spelled as MATLAB code spells them."""
    x = float(x)
    if _math.isnan(x):
        return "NaN"
    if _math.isinf(x):
        return "Inf" if x > 0 else "-Inf"
    return "%.2g" % x


def _not_square(name, rows, cols):
    return (
        "Sagebrush:%s:notSquare" % name,
        "%s needs a square matrix, but A is %d-by-%d, so nothing was computed."
        % (name, rows, cols),
    )


# sqrtm

def sqrtm_not_square(rows, cols):
    """Error. [S], input argument A: a square matrix."""
    return _not_square("sqrtm", rows, cols)


def sqrtm_singular():
    """Warning. [S], description: a singular A might have no square root."""
    return (
        # (identifiers from one run in MATLAB R2026b (26.2) Update 2, 2026-12-27, made with permission for these two names only)
        "MATLAB:sqrtm:SingularMatrix",
        "sqrtm found an eigenvalue of A that is zero up to rounding, so a "
        "square root might not exist; check that X*X gives A before using X.",
    )


def sqrtm_inaccurate(residual):
    """Warning. residual is norm(A-X^2,1)/norm(A,1), as [S] defines it."""
    return (
        "Sagebrush:sqrtm:largeResidual",
        "sqrtm returned an X whose square does not reproduce A well "
        "(relative residual %s), so its digits should not be trusted."
        % _num(residual),
    )


# logm

def logm_not_square(rows, cols):
    """Error. [L], input argument A: a square matrix."""
    return _not_square("logm", rows, cols)


def logm_negative_eigenvalue():
    """Warning. [L], description: a negative real eigenvalue, so no principal
    logarithm; a nonprincipal one is computed."""
    return (
        # (identifiers from one run in MATLAB R2026b (26.2) Update 2, 2026-12-27, made with permission for these two names only)
        "MATLAB:logm:nonPosRealEig",
        "logm found an eigenvalue of A that is, up to rounding, on the "
        "negative real axis, so L might not be the principal logarithm.",
    )


def logm_singular():
    """Warning. [L], description and tips: A is singular."""
    return (
        "Sagebrush:logm:singularInput",
        "logm found an eigenvalue of A that is zero up to rounding, and a "
        "singular matrix has no finite logarithm, so L might be meaningless.",
    )


def logm_too_many_roots():
    """Warning. [L], exitflag = 1."""
    return (
        "Sagebrush:logm:rootLimit",
        "logm reached its limit on repeated square roots of A, so L may have "
        "fewer correct digits than usual.",
    )


# funm

def funm_not_square(rows, cols):
    """Error. [F], description: a square matrix argument A."""
    return _not_square("funm", rows, cols)


def funm_taylor_not_converged(max_terms):
    """Warning. [F], exitflag = 1; max_terms is options.MaxTerms."""
    return (
        "Sagebrush:funm:taylorLimit",
        "funm stopped a Taylor series after %d terms before it settled, so F "
        "may have fewer correct digits than usual." % max_terms,
    )


def funm_too_many_roots(max_sqrt):
    """Warning. [F], exitflag = 1 for @log; max_sqrt is options.MaxSqrt."""
    return (
        "Sagebrush:funm:rootLimit",
        "funm reached its limit of %d square roots while computing a "
        "logarithm, so F may have fewer correct digits than usual." % max_sqrt,
    )


def funm_no_derivatives(fun_name, order):
    """Error. [F], argument fun: fun(x,k) gives the k-th derivative at x."""
    return (
        "Sagebrush:funm:missingDerivative",
        "funm needs derivative number %d of %s for this matrix, but could not "
        "get it from a call of the form fun(x,k), so F was not computed."
        % (order, fun_name),
    )


# When to show them

def _finite_complex(values):
    out = [complex(v) for v in values]
    if not all(_math.isfinite(z.real) and _math.isfinite(z.imag) for z in out):
        raise ValueError("the real and imaginary parts must be finite")
    return out


def scaled_moduli(eigenvalues):
    """The moduli, as a list of finite floats, safe to pass to singular.

    If a modulus would overflow although both parts are finite, all moduli are
    halved; that is enough, as abs(z) <= sqrt(2)*realmax < 2*realmax.
    Otherwise they are returned as they are. A nonzero modulus never becomes
    zero. NaN or Inf in a part raises ValueError.
    """
    lam = _finite_complex(eigenvalues)
    r = [_math.hypot(z.real, z.imag) for z in lam]
    if all(_math.isfinite(v) for v in r):
        return r
    return [
        max(_math.hypot(z.real / 2, z.imag / 2), _math.ulp(0.0)) if z else 0.0
        for z in lam
    ]


def singular(eigenvalue_moduli, n, eps):
    """True if the smallest modulus is at most n*eps times the largest.

    The caller may pass any of these, for the diagonal of the triangular Schur
    factor:

    - the moduli themselves, if all are finite;
    - the moduli all scaled by one common power of two, since only their ratio
      matters, provided no nonzero one becomes zero; scaled_moduli does this;
    - the eigenvalues themselves, real or complex, with finite parts.

    An infinite or NaN entry raises ValueError: a modulus that has already
    overflowed can't be repaired here.

    The Schur factor belongs to a matrix A + E with
    norm(E) <= p(n)*eps*norm(A) [LUG]; p(n) = n, and the largest modulus in
    place of norm(A), are our choices. Pass eps = 0 if A was triangular to
    begin with: its diagonal is exact, so only a true zero counts. An empty A
    is not singular.
    """
    r = scaled_moduli(eigenvalue_moduli)
    if not r:
        return False
    # Fractions, so that n*eps*max neither underflows nor rounds.
    return Fraction(min(r)) <= int(n) * Fraction(float(eps)) * Fraction(max(r))


def on_negative_axis(eigenvalues, n, eps):
    """True if some eigenvalue is negative real up to the tolerance of singular.

    That is: real part below zero and abs(imaginary part) <= n*eps*(largest
    modulus). Eigenvalues that are zero up to the same tolerance are left to
    singular. eps = 0 asks for exactly negative real ones. Pass the
    eigenvalues unscaled; any with finite parts will do, others raise
    ValueError.
    """
    # Exact squares in place of moduli: no overflow, underflow or rounding.
    lam = [(Fraction(z.real), Fraction(z.imag))
           for z in _finite_complex(eigenvalues)]
    squares = [x * x + y * y for x, y in lam]
    tol2 = (int(n) * Fraction(float(eps))) ** 2 * max(squares, default=0)
    return any(x < 0 and y * y <= tol2 < m
               for (x, y), m in zip(lam, squares))


def residual_too_large(relative_residual, n, eps):
    """True if the residual exceeds min(10*n^3*eps, sqrt(eps)), or is NaN.

    n^3 comes from the backward error bound (9) of [DHR]; the factor 10 and
    the ceiling sqrt(eps), half of the digits, are our choices.
    """
    return not relative_residual <= min(10 * n**3 * eps, _math.sqrt(eps))


def max_square_roots(eps):
    """Square roots after which logm should give up: 62 double, 30 single.

    The smallest k for which every number z of the class, on the principal
    branch, has abs(log(z))/2^k <= eps. Then z^(1/2^k) is 1 to within about
    eps, so another root tells nothing more about the eigenvalues. For funm
    use options.MaxSqrt instead, whose default [F] gives as 100.
    """
    smallest = {2.0**-52: 1074, 2.0**-23: 149}  # smallest number 2^-value
    if eps not in smallest:
        raise ValueError("eps must be that of double or single")
    largest_log = _math.hypot(smallest[eps] * _math.log(2), _math.pi)
    return _math.ceil(_math.log2(largest_log / eps))
