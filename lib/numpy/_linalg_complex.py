"""Complex decompositions for numpy.linalg, loaded on the first complex call."""

import cmath as _cmath
import math as _math

import numpy as _np
from _numpy import _admit_work
from numpy.linalg import (LinAlgError, _complex_stack, _complex_types, _count, _float, _lead_indices, _ldexp, _square,
                          svd as _real_svd)


def ceigvals(a):
    """The eigenvalues of complex matrices (complex64 for complex64, as NumPy's), as LAPACK's zgeev computes them:
    scaled into range (zlascl), balanced (zgebal), reduced to Hessenberg form (zgehd2), then zlahqr's shifted QR
    algorithm, the eigenvalues stored where they deflate."""
    if a.ndim < 2:
        raise LinAlgError("%d-dimensional array given. Array must be at least two-dimensional" % a.ndim)
    _square(a)
    t = _np.complex64 if a.dtype == _np.complex64 else _np.complex128
    n = a.shape[-1]
    lead = a.shape[:-2]
    # (one admission before anything is allocated: the finite mask, the stack's complex128 eigenvalues and their
    # cast to t, and one matrix's workspace)
    _admit_work(a.size + _count(lead) * n * (16 + _np.dtype(t).itemsize) + (_eig_work(n) if a.size else 0),
                "eigvals")
    if not _np.all(_np.isfinite(a)):
        raise LinAlgError("Array must not contain infs or NaNs")
    if n == 0 or a.size == 0:
        return _np.zeros(lead + (n,), dtype=t)
    out = _np.empty((_count(lead), n), dtype=_np.complex128)
    # (each matrix by its index, never a reshaped copy of a non-contiguous stack)
    for flat, i in enumerate(_lead_indices(lead)):
        out[flat] = _ceigvals1([[complex(z) for z in row] for row in a[i].tolist()], n)
    return out.reshape(lead + (n,)).astype(t)


# One matrix's peak working memory in bytes, its results included, for the admissions of _complex_stack. The
# nested Python lists (a copy of the matrix from tolist(), the working rows, the vectors or factors as lists) are
# counted at 64 bytes per complex entry each (a complex object and its list slot measure about 51 bytes of heap),
# and each array result and temporary at 16 bytes per entry.
def _eig_work(n):
    return 256 * n * n


def _cholesky_work(n):
    return 192 * n * n


def _qr_work(m, n, mode):
    k = min(m, n)
    q = m if mode == "complete" else k
    return 128 * (m * n + (m * q + q * n if mode in ("reduced", "complete") else 0)) + 128 * k


def _svd_work(m, n, full, uv):
    k, large = min(m, n), max(m, n)
    return 256 * m * n + (256 * (k * k + large * (large if full else k)) if uv else 0)


def _hermitian_svd_work(n):
    # (eigh's, then the reordered vectors, their conjugate and its scaled copy, and the length-n temporaries)
    return _eig_work(n) + 64 * n * n + 64 * n


_SAFMIN, _ULP = 2.0 ** -1022, 2.0 ** -52


def _rdiv(z, d):
    # (a complex number divided by a real one, part by part, as Fortran divides)
    return complex(z.real / d, z.imag / d)


def _nrm2(parts):
    """LAPACK's dznrm2 (Blue's algorithm) of the real and imaginary parts listed: their squares summed in order
    in its middle range; hypot outside it"""
    if all(q == 0 or 2.0 ** -511 <= abs(q) <= 2.0 ** 486 for q in parts):
        return _math.sqrt(sum(q * q for q in parts))
    return _math.hypot(*parts)


def _dlapy3(x, y, z):
    w = max(abs(x), abs(y), abs(z))
    if w == 0 or w > 1.7976931348623157e308:
        return abs(x) + abs(y) + abs(z)
    return w * _math.sqrt((abs(x) / w) ** 2 + (abs(y) / w) ** 2 + (abs(z) / w) ** 2)


def _zladiv(x, y):
    """LAPACK's zladiv: x / y by Baudin and Smith's robust algorithm (dladiv)"""
    a, b, c, d = x.real, x.imag, y.real, y.imag
    ab, cd, s = max(abs(a), abs(b)), max(abs(c), abs(d)), 1.0
    ov, un, eps = 1.7976931348623157e308, _SAFMIN, 2.0 ** -53
    be = 2.0 / (eps * eps)
    if ab >= 0.5 * ov:
        a, b, s = 0.5 * a, 0.5 * b, 2.0 * s
    if cd >= 0.5 * ov:
        c, d, s = 0.5 * c, 0.5 * d, 0.5 * s
    if ab <= un * 2.0 / eps:
        a, b, s = a * be, b * be, s / be
    if cd <= un * 2.0 / eps:
        c, d, s = c * be, d * be, s * be

    def div2(a, b, c, d, r, t):
        if r != 0:
            br = b * r
            return (a + br) * t if br != 0 else a * t + (b * t) * r
        return (a + d * (b / c)) * t

    def div1(a, b, c, d):
        r = d / c
        t = 1.0 / (c + d * r)
        return div2(a, b, c, d, r, t), div2(b, -a, c, d, r, t)
    if abs(d) <= abs(c):
        p, q = div1(a, b, c, d)
    else:
        p, q = div1(b, a, d, c)
        q = -q
    return complex(p * s, q * s)


def _zlascl(rows, cfrom, cto):
    """LAPACK's zlascl: the entries of the lists in rows multiplied by cto/cfrom, in steps that neither overflow nor
    underflow"""
    small, big = _SAFMIN, 1.0 / _SAFMIN
    done = False
    while not done:
        cfrom1 = cfrom * small
        if cfrom1 == cfrom:
            # (cfrom infinite: a zero multiplier, as LAPACK's)
            mul, done = cto / cfrom, True
        elif cto / big == cto:
            # (cto infinite or zero: multiplied by it)
            mul, done = cto, True
        elif abs(cfrom1) > abs(cto) and cto != 0:
            mul, cfrom = small, cfrom1
        elif abs(cto / big) > abs(cfrom):
            mul, cto = big, cto / big
        else:
            mul, done = cto / cfrom, True
        for row in rows:
            for k in range(len(row)):
                # (part by part, as Fortran multiplies by a real)
                row[k] = complex(row[k].real * mul, row[k].imag * mul)


def _zlarfg(alpha, x):
    """LAPACK's zlarfg: (beta, tau, v), the reflector I - tau [1; v] [1; v]^H taking (alpha, x) to (beta, 0)"""
    xnorm = _nrm2([c for z in x for c in (z.real, z.imag)])
    if xnorm == 0 and alpha.imag == 0:
        return alpha, 0j, list(x)
    beta = -_math.copysign(_dlapy3(alpha.real, alpha.imag, xnorm), alpha.real)
    safmin, knt = _SAFMIN / 2.0 ** -53, 0
    if abs(beta) < safmin:
        # (rescaled until beta is representable well, as LAPACK does)
        while abs(beta) < safmin and knt < 20:
            knt += 1
            x = [_rdiv(z, safmin) for z in x]
            beta, alpha = beta / safmin, _rdiv(alpha, safmin)
        xnorm = _nrm2([c for z in x for c in (z.real, z.imag)])
        beta = -_math.copysign(_dlapy3(alpha.real, alpha.imag, xnorm), alpha.real)
    tau = complex((beta - alpha.real) / beta, -alpha.imag / beta)
    scal = _zladiv(1 + 0j, alpha - beta)
    for _ in range(knt):
        beta *= safmin
    return complex(beta), tau, [z * scal for z in x]


def _ceigvals1(H, n, vectors=False):
    Z = _eye_rows(n, n) if vectors else None
    perm = list(range(n)) if vectors else None
    abs1 = lambda z: abs(z.real) + abs(z.imag)
    # (zgeev: a matrix whose largest entry is out of [2^-459, 2^459] scaled into it, its eigenvalues scaled back)
    # (the largest modulus by hypot, which is inf where abs() would raise, as LAPACK's zlange)
    anrm = max(_math.hypot(z.real, z.imag) for row in H for z in row)
    cscale = 2.0 ** -459 if 0 < anrm < 2.0 ** -459 else 2.0 ** 459 if anrm > 2.0 ** 459 else None
    if cscale is not None:
        _zlascl(H, anrm, cscale)
    # zgebal: rows and columns isolating an eigenvalue moved out of the active block [lo, hi], then rows and
    # columns scaled by powers of 2 until their norms are near each other
    def exchange(i, j):
        for row in H:
            row[i], row[j] = row[j], row[i]
        H[i], H[j] = H[j], H[i]
        if vectors:
            perm[i], perm[j] = perm[j], perm[i]
    lo, hi = 0, n - 1
    found = True
    while found:
        found = False
        for i in range(hi, -1, -1):
            if all(j == i or H[i][j] == 0 for j in range(hi + 1)):
                exchange(i, hi)
                found = True
                if hi == 0:
                    break
                hi -= 1
        if hi == 0:
            found = False
    found = hi > 0
    while found:
        found = False
        for j in range(lo, hi + 1):
            if all(i == j or H[i][j] == 0 for i in range(lo, hi + 1)):
                exchange(j, lo)
                found = True
                lo += 1
    sfmin1 = _SAFMIN / _ULP
    sfmax1, sfmin2 = 1 / sfmin1, sfmin1 * 2
    sfmax2 = 1 / sfmin2
    scale = [1.0] * n
    noconv = hi > lo
    while noconv:
        noconv = False
        for i in range(lo, hi + 1):
            c = _nrm2([q for j in range(lo, hi + 1) for q in (H[j][i].real, H[j][i].imag)])
            r = _nrm2([q for j in range(lo, hi + 1) for q in (H[i][j].real, H[i][j].imag)])
            ca = max(abs(H[j][i]) for j in range(hi + 1))
            ra = max(abs(H[i][j]) for j in range(lo, n))
            if c == 0 or r == 0:
                continue
            g, f, s = r / 2, 1.0, c + r
            while c < g and max(f, c, ca) < sfmax2 and min(r, g, ra) > sfmin2:
                f, c, ca, r, g, ra = f * 2, c * 2, ca * 2, r / 2, g / 2, ra / 2
            g = c / 2
            while g >= r and max(r, ra) < sfmax2 and min(f, c, g, ca) > sfmin2:
                f, c, g, ca, r, ra = f / 2, c / 2, g / 2, ca / 2, r * 2, ra * 2
            if c + r >= 0.95 * s:
                continue
            if f < 1 and scale[i] < 1 and f * scale[i] <= sfmin1:
                continue
            if f > 1 and scale[i] > 1 and scale[i] >= sfmax1 / f:
                continue
            scale[i] *= f
            noconv = True
            for j in range(lo, n):
                H[i][j] *= 1 / f
            for j in range(hi + 1):
                H[j][i] *= f
    # zgehd2: Householder reflections to Hessenberg form
    for i in range(lo, hi):
        beta, tau, v = _zlarfg(H[i + 1][i], [H[k][i] for k in range(i + 2, hi + 1)])
        v = [1.0] + v
        H[i + 1][i] = beta
        for k in range(i + 2, hi + 1):
            H[k][i] = 0j
        if tau == 0:
            continue
        m = len(v)
        for r in range(hi + 1):
            sm = sum(H[r][i + 1 + k] * v[k] for k in range(m))
            for k in range(m):
                H[r][i + 1 + k] -= tau * sm * v[k].conjugate()
        if vectors:
            for row in Z:
                sm = sum(row[i + 1 + k] * v[k] for k in range(m))
                for k in range(m):
                    row[i + 1 + k] -= tau * sm * v[k].conjugate()
        ct = tau.conjugate()
        for c in range(i + 1, n):
            sm = sum(v[k].conjugate() * H[i + 1 + k][c] for k in range(m))
            for k in range(m):
                H[i + 1 + k][c] -= ct * v[k] * sm
    # ZLAHQR: accumulate the similarities for a Schur form when vectors
    # are requested, otherwise update only the active block.
    w = [0j] * n
    for i in list(range(lo)) + list(range(hi + 1, n)):
        w[i] = H[i][i]
    ilo, ihi = lo, hi
    for i in range(ilo + 1, ihi + 1):
        # (real subdiagonal entries)
        if H[i][i - 1].imag != 0:
            sc = _rdiv(H[i][i - 1], abs1(H[i][i - 1]))
            sc = _rdiv(sc.conjugate(), abs(sc))
            H[i][i - 1] = complex(abs(H[i][i - 1]))
            for j in range(i, n if vectors else ihi + 1):
                H[i][j] *= sc
            for j in range(0 if vectors else ilo, min(ihi, i + 1) + 1):
                H[j][i] *= sc.conjugate()
            if vectors:
                for row in Z:
                    row[i] *= sc.conjugate()
    ulp = 2.0 ** -52
    smlnum = 2.0 ** -1022 * ((ihi - ilo + 1) / ulp)
    itmax = 30 * max(10, ihi - ilo + 1)
    kdefl = 0
    i = ihi
    while i >= ilo:
        l = ilo
        for its in range(itmax + 1):
            # (a single small subdiagonal entry)
            k = i
            while k > l:
                if abs1(H[k][k - 1]) <= smlnum:
                    break
                tst = abs1(H[k - 1][k - 1]) + abs1(H[k][k])
                if tst == 0:
                    if k - 2 >= ilo:
                        tst += abs(H[k - 1][k - 2].real)
                    if k + 1 <= ihi:
                        tst += abs(H[k + 1][k].real)
                if abs(H[k][k - 1].real) <= ulp * tst:
                    ab = max(abs1(H[k][k - 1]), abs1(H[k - 1][k]))
                    ba = min(abs1(H[k][k - 1]), abs1(H[k - 1][k]))
                    aa = max(abs1(H[k][k]), abs1(H[k - 1][k - 1] - H[k][k]))
                    bb = min(abs1(H[k][k]), abs1(H[k - 1][k - 1] - H[k][k]))
                    s = aa + ab
                    if ba * (ab / s) <= max(smlnum, ulp * (bb * (aa / s))):
                        break
                k -= 1
            l = k
            if l > ilo:
                H[l][l - 1] = 0j
            if l >= i:
                break
            kdefl += 1
            i1, i2 = (0, n - 1) if vectors else (l, i)
            if kdefl % 20 == 0:
                t = 0.75 * abs(H[i][i - 1].real) + H[i][i]
            elif kdefl % 10 == 0:
                t = 0.75 * abs(H[l + 1][l].real) + H[l][l]
            else:
                # (Wilkinson's shift)
                t = H[i][i]
                u = _cmath.sqrt(H[i - 1][i]) * _cmath.sqrt(H[i][i - 1])
                s = abs1(u)
                if s != 0:
                    x = 0.5 * (H[i - 1][i - 1] - t)
                    sx = abs1(x)
                    s = max(s, sx)
                    xs, us = _rdiv(x, s), _rdiv(u, s)
                    y = s * _cmath.sqrt(xs * xs + us * us)
                    if sx > 0 and _rdiv(x, sx).real * y.real + _rdiv(x, sx).imag * y.imag < 0:
                        y = -y
                    t = t - u * _zladiv(u, x + y)
            # (two consecutive small subdiagonal entries)
            m = i - 1
            while m > l:
                h11, h22 = H[m][m], H[m + 1][m + 1]
                h11s = h11 - t
                h21 = H[m + 1][m].real
                s = abs1(h11s) + abs(h21)
                h11s, h21 = _rdiv(h11s, s), h21 / s
                v = [h11s, complex(h21)]
                h10 = H[m][m - 1].real
                if abs(h10) * abs(h21) <= ulp * (abs1(h11s) * (abs1(h11) + abs1(h22))):
                    break
                m -= 1
            else:
                h11s = H[l][l] - t
                s = abs1(h11s) + abs(H[l + 1][l].real)
                v = [_rdiv(h11s, s), complex(H[l + 1][l].real / s)]
            # (the single-shift QR step)
            for k in range(m, i):
                if k > m:
                    v = [H[k][k - 1], H[k + 1][k - 1]]
                v0, t1, (v2,) = _zlarfg(v[0], [v[1]])
                if k > m:
                    H[k][k - 1] = v0
                    H[k + 1][k - 1] = 0j
                t2 = (t1 * v2).real
                for j in range(k, i2 + 1):
                    sm = t1.conjugate() * H[k][j] + t2 * H[k + 1][j]
                    H[k][j] -= sm
                    H[k + 1][j] -= sm * v2
                for j in range(i1, min(k + 2, i) + 1):
                    sm = t1 * H[j][k] + t2 * H[j][k + 1]
                    H[j][k] -= sm
                    H[j][k + 1] -= sm * v2.conjugate()
                if vectors:
                    for row in Z:
                        sm = t1 * row[k] + t2 * row[k + 1]
                        row[k] -= sm
                        row[k + 1] -= sm * v2.conjugate()
                if k == m and m > l:
                    temp = 1 - t1
                    temp = _rdiv(temp, abs(temp))
                    H[m + 1][m] *= temp.conjugate()
                    if m + 2 <= i:
                        H[m + 2][m + 1] *= temp
                    for j in range(m, i + 1):
                        if j != m + 1:
                            for jj in range(j + 1, i2 + 1):
                                H[j][jj] *= temp
                            for jj in range(i1, j):
                                H[jj][j] *= temp.conjugate()
                            if vectors:
                                for row in Z:
                                    row[j] *= temp.conjugate()
            temp = H[i][i - 1]
            if temp.imag != 0:
                rtemp = abs(temp)
                H[i][i - 1] = complex(rtemp)
                temp = _rdiv(temp, rtemp)
                for jj in range(i + 1, i2 + 1):
                    H[i][jj] *= temp.conjugate()
                for jj in range(i1, i):
                    H[jj][i] *= temp
                if vectors:
                    for row in Z:
                        row[i] *= temp
        else:
            raise LinAlgError("Eigenvalues did not converge")
        w[i] = H[i][i]
        kdefl = 0
        i = l - 1
    if vectors:
        V = _triangular_vectors(H, w, Z, perm, scale)
    if cscale is not None:
        _zlascl([w], cscale, anrm)
    return (w, V) if vectors else w


def _triangular_vectors(T, w, Z, perm, scale):
    """Right Schur vectors by triangular substitution (ZTREVC), then undo balance."""
    n = len(w)
    V = _eye_rows(n, n)
    norm1 = lambda z: abs(z.real) + abs(z.imag)
    for j, lam in enumerate(w):
        small = max(_SAFMIN * n / _ULP, _ULP * norm1(lam))
        x = [0j] * j + [1 + 0j]
        for i in range(j - 1, -1, -1):
            d = T[i][i] - lam
            if norm1(d) < small:
                d = complex(small)
            value = -sum(T[i][k] * x[k] for k in range(i + 1, j + 1))
            size = norm1(value)
            if size > norm1(d):
                # Keep max(abs1(x)) near one even when two roots coincide.
                ratio = norm1(d) / size
                for k in range(i + 1, j + 1):
                    x[k] *= ratio
                x[i] = _zladiv(_rdiv(value, size), _rdiv(d, norm1(d)))
            else:
                x[i] = _zladiv(value, d)
        col = [sum(row[k] * x[k] for k in range(j + 1)) * f for row, f in zip(Z, scale)]
        norm = _nrm2([v for z in col for v in (z.real, z.imag)])
        col = [_rdiv(z, norm) for z in col]
        pivot = max(range(n), key=lambda k: abs(col[k]))
        mag = abs(col[pivot])
        phase = _rdiv(col[pivot].conjugate(), mag)
        for i, k in enumerate(perm):
            V[k][j] = complex(mag) if i == pivot else col[i] * phase
    return V


def eig(a):
    ct, _ = _complex_types(a)

    def factor(a):
        n = a.shape[0]
        if not _np.all(_np.isfinite(a)):
            raise LinAlgError("Array must not contain infs or NaNs")
        w, v = _ceigvals1(a.tolist(), n, vectors=True) if n else ([], [])
        return _np.array(w, dtype=ct), _array(v, (n, n), ct)

    return _complex_stack(factor, a, lambda m, n: [((n,), ct), ((n, n), ct)], "eig", lambda m, n: _eig_work(n))


def _eye_rows(n, m):
    return [[1 + 0j if i == j else 0j for j in range(m)] for i in range(n)]


def _array(rows, shape, dtype):
    return _np.array(rows, dtype=dtype).reshape(shape)


def cholesky(a, upper):
    ct, _ = _complex_types(a)

    def factor(m):
        n = m.shape[0]
        A = m.tolist()
        L = [[0j] * n for _ in range(n)]
        for j in range(n):
            s = A[j][j].real - sum(z.real * z.real + z.imag * z.imag for z in L[j][:j])
            if s <= 0:
                raise LinAlgError("Matrix is not positive definite")
            d = _math.sqrt(s)
            L[j][j] = complex(d)
            for i in range(j + 1, n):
                v = A[j][i].conjugate() if upper else A[i][j]
                L[i][j] = _rdiv(v - sum(L[i][k] * L[j][k].conjugate() for k in range(j)), d)
        if upper:
            L = [[L[j][i].conjugate() if i < j else L[i][i] if i == j else 0j
                  for j in range(n)] for i in range(n)]
        return _array(L, (n, n), ct)

    return _complex_stack(factor, a, lambda m, n: ((m, n), ct), "cholesky", lambda m, n: _cholesky_work(n))


def qr(a, mode):
    ct, _ = _complex_types(a)

    def shapes(m, n):
        k = min(m, n)
        if mode == "raw":
            return [((n, m), ct), ((k,), ct)]
        if mode == "economic":
            return (m, n), ct
        if mode == "r":
            return (k, n), ct
        q = m if mode == "complete" else k
        return [((m, q), ct), ((q, n), ct)]

    def factor(a):
        m, n = a.shape
        k = min(m, n)
        q = m if mode == "complete" else k
        form_q = mode in ("reduced", "complete")
        if k == 0:
            if form_q:
                return _np.eye(m, q, dtype=ct), _np.empty((q, n), dtype=ct)
            if mode == "raw":
                return _np.empty((n, m), dtype=ct), _np.empty(0, dtype=ct)
            return _np.empty((m if mode == "economic" else 0, n), dtype=ct)
        H = a.tolist()
        tau = []
        # ZGEQRF: the real beta replaces the diagonal and the reflector tail
        # occupies the strict lower triangle. H^H acts on the trailing columns.
        for j in range(k):
            beta, t, v = _zlarfg(H[j][j], [H[i][j] for i in range(j + 1, m)])
            H[j][j] = beta
            for i, x in enumerate(v, j + 1):
                H[i][j] = x
            tau.append(t)
            if t != 0:
                ctau = t.conjugate()
                for c in range(j + 1, n):
                    dot = H[j][c] + sum(x.conjugate() * H[i][c] for i, x in enumerate(v, j + 1))
                    dot *= ctau
                    H[j][c] -= dot
                    for i, x in enumerate(v, j + 1):
                        H[i][c] -= x * dot
        if mode == "raw":
            return _array(H, (m, n), ct).T, _np.array(tau, dtype=ct)
        if mode == "economic":
            return _array(H, (m, n), ct)
        R = _array([[H[i][j] if i <= j else 0j for j in range(n)] for i in range(q)], (q, n), ct)
        if mode == "r":
            return R
        Q = _eye_rows(m, q)
        # ZUNGQR: apply the stored reflectors to the identity, last first.
        for j in range(k - 1, -1, -1):
            if tau[j] == 0:
                continue
            for c in range(q):
                dot = Q[j][c] + sum(H[i][j].conjugate() * Q[i][c] for i in range(j + 1, m))
                dot *= tau[j]
                Q[j][c] -= dot
                for i in range(j + 1, m):
                    Q[i][c] -= H[i][j] * dot
        return _array(Q, (m, q), ct), R

    return _complex_stack(factor, a, shapes, "qr", lambda m, n: _qr_work(m, n, mode))


def _rotation(a, b, z, rho):
    """Right Jacobi rotation diagonalizing a Hermitian 2x2 pivot."""
    delta = (b - a) * 0.5
    t = _math.copysign(rho / (abs(delta) + _math.hypot(delta, rho)), delta)
    c = 1 / _math.hypot(1, t)
    return t, c, _rdiv(z, rho) * (t * c)


def _rotate(rows, p, q, c, s):
    cs = s.conjugate()
    for row in rows:
        x, y = row[p], row[q]
        row[p], row[q] = c * x - cs * y, s * x + c * y


def _power_scale(rows):
    """Scale finite data before rotations so that sums of squares stay in range."""
    big = max((max(abs(z.real), abs(z.imag)) for row in rows for z in row), default=0.0)
    exponent = _math.frexp(big)[1] if big else 0
    if not -450 < exponent < 450:
        for row in rows:
            for i, z in enumerate(row):
                row[i] = complex(_math.ldexp(z.real, -exponent), _math.ldexp(z.imag, -exponent))
        return exponent
    return 0


def eigh(a, upper):
    ct, rt = _complex_types(a)

    def factor(a):
        n = a.shape[0]
        data = a.tolist()
        H = [[0j] * n for _ in range(n)]
        for i in range(n):
            H[i][i] = complex(data[i][i].real)
            for j in range(i):
                z = data[j][i].conjugate() if upper else data[i][j]
                H[i][j], H[j][i] = z, z.conjugate()
        V = _eye_rows(n, n)
        if all(_math.isfinite(z.real) and _math.isfinite(z.imag) for row in H for z in row):
            exponent = _power_scale(H)
            # Two-sided cyclic Jacobi for the Hermitian eigenproblem.
            for _ in range(50):
                changed = False
                for p in range(n):
                    for q in range(p + 1, n):
                        ap, aq, z = H[p][p].real, H[q][q].real, H[p][q]
                        rho = abs(z)
                        if rho <= (_ULP / 4) * max(abs(ap), abs(aq)):
                            continue
                        t, c, s = _rotation(ap, aq, z, rho)
                        cs = s.conjugate()
                        for i in range(n):
                            if i != p and i != q:
                                x, y = H[i][p], H[i][q]
                                x, y = c * x - cs * y, s * x + c * y
                                H[i][p], H[p][i] = x, x.conjugate()
                                H[i][q], H[q][i] = y, y.conjugate()
                        H[p][p], H[q][q] = complex(ap - t * rho), complex(aq + t * rho)
                        H[p][q] = H[q][p] = 0j
                        _rotate(V, p, q, c, s)
                        changed = True
                if not changed:
                    break
            else:
                raise LinAlgError("Eigenvalues did not converge")
        else:
            # (NumPy returns NaN eigenvalues here, with vectors that depend on where the infs or NaNs are)
            raise NotImplementedError("eigh of a complex matrix with infs or NaNs is not supported by "
                                      "sagebrush's numpy.linalg yet")
        order = sorted(range(n), key=lambda j: H[j][j].real)
        w = _np.array([H[j][j].real for j in order], dtype=_np.float64)
        return _ldexp(w, exponent).astype(rt, copy=False), _array([[row[j] for j in order] for row in V], (n, n), ct)

    return _complex_stack(factor, a, lambda m, n: [((n,), rt), ((n, n), ct)], "eigh", lambda m, n: _eig_work(n))


def _unit_vectors(cols, size, count):
    """Replace missing columns and extend the orthonormal basis to count."""
    basis = [v for v in cols if v is not None]
    cursor = 0
    for j in range(count):
        if j < len(cols) and cols[j] is not None:
            continue
        while cursor < size:
            v = [1 + 0j if i == cursor else 0j for i in range(size)]
            cursor += 1
            for _ in range(2):
                for u in basis:
                    dot = sum(x.conjugate() * y for x, y in zip(u, v))
                    v = [y - x * dot for x, y in zip(u, v)]
            norm = _nrm2([x for z in v for x in (z.real, z.imag)])
            if norm > _math.sqrt(_ULP):
                v = [_rdiv(z, norm) for z in v]
                basis.append(v)
                if j < len(cols):
                    cols[j] = v
                else:
                    cols.append(v)
                break
        else:
            raise LinAlgError("SVD did not converge")
    return cols


def svd(a, full, uv, hermitian):
    ct, rt = _complex_types(a)
    if hermitian:
        _square(a)
        n = a.shape[-1]
        spec = [((n, n), ct), ((n,), rt), ((n, n), ct)] if uv else ((n,), rt)

        def hermitian_svd(m):
            w, v = eigh(m, False)
            # (an integer index array, also when it is empty, n = 0)
            order = _np.array(sorted(range(n), key=lambda j: (abs(w[j]), j), reverse=True), dtype=_np.int64)
            s = _np.abs(w[order])
            if not uv:
                return s
            v = v[:, order]
            return v, s, (v.conj() * _np.sign(w[order])).T

        return _complex_stack(hermitian_svd, a, lambda m, n: spec, "svd", lambda m, n: _hermitian_svd_work(n))

    def shapes(m, n):
        k = min(m, n)
        return [((m, m if full else k), ct), ((k,), rt), ((n if full else k, n), ct)] if uv else ((k,), rt)

    def factor(a):
        m, n = a.shape
        k, large = min(m, n), max(m, n)
        if k == 0:
            s = _np.empty(0, dtype=rt)
            if not uv:
                return s
            return (_np.eye(m, m if full else 0, dtype=ct), s, _np.eye(n if full else 0, n, dtype=ct))
        H = a.tolist()
        if any(_math.isnan(z.real) or _math.isnan(z.imag) for row in H for z in row):
            raise LinAlgError("SVD did not converge")
        if any(_math.isinf(z.real) or _math.isinf(z.imag) for row in H for z in row):
            s = _np.full(k, float("nan"), dtype=rt)
            if not uv:
                return s
            if m == n == 1:
                nan = complex(float("nan"), float("nan"))
                return _np.full((1, 1), nan, dtype=ct), s, _np.eye(1, dtype=ct)
            # (NumPy returns NaN singular values and vectors here, partly NaN and partly unit vectors)
            raise NotImplementedError("svd with vectors of a complex matrix with infs is not supported by "
                                      "sagebrush's numpy.linalg yet")
        wide = m < n
        if wide:
            H = [[H[i][j].conjugate() for i in range(m)] for j in range(n)]
        V = _eye_rows(k, k) if uv else None
        exponent = _power_scale(H)
        # One-sided cyclic Jacobi: orthogonalize columns of the taller operand.
        for _ in range(50):
            changed = False
            for p in range(k):
                for q in range(p + 1, k):
                    ap, aq, z = 0.0, 0.0, 0j
                    for row in H:
                        x, y = row[p], row[q]
                        ap += x.real * x.real + x.imag * x.imag
                        aq += y.real * y.real + y.imag * y.imag
                        z += x.conjugate() * y
                    rho = abs(z)
                    if rho <= (_ULP / 2) * _math.sqrt(ap) * _math.sqrt(aq):
                        continue
                    _, c, s = _rotation(ap, aq, z, rho)
                    _rotate(H, p, q, c, s)
                    if uv:
                        _rotate(V, p, q, c, s)
                    changed = True
            if not changed:
                break
        else:
            raise LinAlgError("SVD did not converge")
        norms = [_nrm2([x for row in H for x in (row[j].real, row[j].imag)]) for j in range(k)]
        order = sorted(range(k), key=lambda j: -norms[j])
        S = _ldexp(_np.array([norms[j] for j in order], dtype=_np.float64), exponent).astype(rt, copy=False)
        if not uv:
            return S
        cols = [[_rdiv(row[j], norms[j]) for row in H] if norms[j] else None for j in order]
        cols = _unit_vectors(cols, large, large if full else k)
        U = _array(cols, (len(cols), large), ct).T
        Vh = _array([[row[j].conjugate() for row in V] for j in order], (k, k), ct)
        return (Vh.conj().T, S, U.conj().T) if wide else (U, S, Vh)

    return _complex_stack(factor, a, shapes, "svd", lambda m, n: _svd_work(m, n, full, uv))


def _inrange(m):
    """(m * 2^k, k): m's largest entry brought just inside [2^-969, 2^969] when it is outside, as LAPACK's dgelsd
    scales (to its smlnum or bignum, here by a power of 2: exact); entries well inside that range are left alone"""
    big = float(_np.max(_np.abs(m))) if m.size else 0.0
    if big == 0 or big != big or big == float("inf") or 2.0 ** -969 <= big <= 2.0 ** 969:
        return m, 0
    e = _math.frexp(big)[1]
    k = 969 - e if big > 1 else -968 - e
    return _ldexp(m, k), k


def _colldexp(x, ks):
    """x's column j times 2^ks[j], exactly"""
    if len(set(ks)) <= 1:
        return _ldexp(x, ks[0]) if ks else x
    return _np.stack([_ldexp(x[:, j], kj) for j, kj in enumerate(ks)], axis=1)


def _ssq(r, t):
    """(q, k): the sum of the squares of r * 2^t as q * 2^k, r brought near 1 first, so that neither over- nor
    underflows"""
    big = float(_np.max(_np.abs(r))) if r.size else 0.0
    e = _math.frexp(big)[1] if 0 < big < float("inf") else 0
    r = _ldexp(r, -e)
    return float(_np.sum(r * r)), 2 * (e + t)


def _qrtail(M, R, cplx):
    """for each column b of R, (r, t): r * 2^t the part of Q^T b below M's rows, Q from the Householder QR of
    [M, R], as LAPACK's dgelsd's residual (its sum of squares b's distance from M's range); a column whose largest
    entry is outside [2^-459, 2^459] (about LAPACK's smlnum and bignum) brought just inside first (exact), so
    that the QR neither over- nor underflows, and no column scaled that needn't be (so that none of its small
    entries underflows); a column with an infinity or a NaN (whose residual is NaN) zeroed, so that it doesn't
    reach the others. For a complex a (M its real form), zgelsd's: the part of Q^H b below a's n rows, Q from the
    complex Householder QR (zgeqrf's), which differs from the real QR's part below M's 2n rows where a column of a
    is 0 (a NaN cutoff)"""
    A = _np.concatenate([M, _np.where(_np.all(_np.isfinite(R), axis=0), R, 0.0)], axis=1)
    es = []
    for j in range(A.shape[1]):
        e = _math.frexp(float(_np.max(_np.abs(A[:, j]))))[1] if A.shape[0] else 0
        es.append(e - 459 if e > 459 else e + 459 if e < -459 else 0)
    A, p = _colldexp(A, [-e for e in es]), M.shape[1]
    if not cplx:
        T = _np.linalg.qr(A, mode="r")[p:, p:]
        return [(T[:, j], es[p + j]) for j in range(R.shape[1])]
    hm, hn = M.shape[0] // 2, M.shape[1] // 2
    Z = _np.concatenate([A[:hm, :hn] + 1j * A[hm:, :hn], A[:hm, p:] + 1j * A[hm:, p:]], axis=1)
    for j in range(min(hn, hm)):
        # (zlarfg's reflector H for Z's column j, H^H applied to the columns after it)
        x = Z[j:, j]
        al, xn = complex(x[0]), float(_np.sqrt(_np.sum(x[1:].real ** 2 + x[1:].imag ** 2)))
        if xn == 0 and al.imag == 0:
            continue
        beta = -_math.copysign(_math.hypot(_math.hypot(al.real, al.imag), xn), al.real)
        tau = complex((beta - al.real) / beta, -al.imag / beta)
        v = _np.concatenate([_np.ones(1, dtype=complex), x[1:] * (1 / (al - beta))])
        C = Z[j:, j + 1:]
        Z[j:, j + 1:] = C - tau.conjugate() * _np.outer(v, v.conj() @ C)
    T = Z[hn:, hn:]
    return [(_np.concatenate([T[:, j].real, T[:, j].imag]), es[p + j]) for j in range(R.shape[1])]


def lstsq_stacked(a, b, r, cs):
    """numpy.linalg.lstsq for a complex a or b, r the checked rcond array and cs its values as floats: an array
    rcond broadcast as the gufunc's third input, as the real path's (one solve per cutoff, stacked; several cutoffs
    or none: NumPy's ambiguous truth value)."""
    if r.ndim == 0:
        return lstsq(a, b, cs[0])
    res = [lstsq(a, b, c) for c in cs]
    m, n = a.shape
    rank = _np.array([t[2] for t in res], dtype=_np.int32).reshape(r.shape)
    full = not (rank != n or m <= n)
    x, resid, s = (_np.array([t[i] for t in res], dtype=res[0][i].dtype).reshape(r.shape + res[0][i].shape)
                   for i in (0, 1, 3))
    return x, resid if full else _np.zeros(0, dtype=s.dtype), rank, s


def lstsq(a, b, rcond):
    """numpy.linalg.lstsq, as LAPACK's dgelsd and zgelsd. A complex a is solved as the real problem
    [[Re a, -Im a], [Im a, Re a]] [Re x; Im x] = [Re b; Im b], whose singular values are a's, each twice, kept or
    dropped in pairs (so that x stays linear in b); a complex b with a real a as one real problem for b's real
    and imaginary parts together."""
    vec = b.ndim == 1
    B = b.reshape(-1, 1) if vec else b
    for t in (a, B):
        if t.ndim != 2:
            raise LinAlgError("%d-dimensional array given. Array must be two-dimensional" % t.ndim)
    m, n = a.shape
    if B.shape[0] != m:
        raise LinAlgError("Incompatible dimensions")
    single = a.dtype in (_np.float32, _np.complex64) and b.dtype in (_np.float32, _np.complex64)
    cb = a.dtype.kind == "c" or b.dtype.kind == "c"
    # (computed in double precision, single too, as NumPy's: its machine precision)
    eps = _np.finfo(_np.float64).eps
    if rcond is None:
        rcond = eps * max(m, n)
    # (LAPACK's: a cutoff of 0 or less, or of 1 or more, is machine precision, dlamch's eps, 2^-53; a NaN one drops
    # nothing)
    if rcond <= 0 or rcond >= 1:
        rcond = eps / 2
    # (LAPACK's SVD fails on a matrix with an infinity or a NaN; NumPy reports that)
    if not _np.all(_np.isfinite(a)):
        raise LinAlgError("SVD did not converge in Linear Least Squares")
    k = B.shape[1]
    cplx = a.dtype.kind == "c"
    if cplx:
        ar, ai = _float(a.real), _float(a.imag)
        M = _np.concatenate([_np.concatenate([ar, -ai], axis=1), _np.concatenate([ai, ar], axis=1)], axis=0)
        R = _np.concatenate([_float(B.real), _float(B.imag)], axis=0)
    else:
        M = _float(a)
        R = _np.concatenate([_float(B.real), _float(B.imag)], axis=1) if cb else _float(B)
    # (the matrix, and each right-hand side apart from the others, scaled into range as LAPACK scales: exact,
    # undone on x and the residuals; nothing scaled that needn't be, so no part of b underflows)
    M, km = _inrange(M)
    cols = [_inrange(R[:, j]) for j in range(R.shape[1])]
    kr = [kj for _, kj in cols]
    if cols:
        R = _np.stack([c for c, _ in cols], axis=1)
    u, s, vh = _real_svd(M, full_matrices=False)
    sv = s[::2] if cplx else s
    # (dropped where at most the cutoff, as LAPACK's dlalsd: a NaN cutoff keeps all; a zero matrix has rank 0
    # and x 0 whatever b, as dgelsd's)
    keep = ~(sv <= rcond * (sv.max() if sv.size else 0.0)) if _np.any(M) else _np.zeros(sv.shape, dtype=bool)
    rank = _np.int32(_np.sum(keep))
    if cplx:
        keep = _np.repeat(keep, 2)
        # (each pair's members equal in exact arithmetic: both divided by the pair's larger, so that a member
        # lost to rounding (computed as 0) doesn't divide by 0)
        s = _np.repeat(s[::2], 2)
        # (and a member's vectors (u', v') signed as J u, J v, J: [p; q] -> [-q; p], which M commutes with: for
        # a computed pair (u, s, v) and (u', s', v') u'.J u and v'.J v have the same sign, unless s' is lost to
        # rounding, when u' and v' come with independent signs; there v' negated)
        hm, hn = u.shape[0] // 2, vh.shape[1] // 2
        u0, u1, v0, v1 = u[:, ::2], u[:, 1::2], vh[::2].T, vh[1::2].T
        du = _np.sum(u1[hm:] * u0[:hm] - u1[:hm] * u0[hm:], axis=0)
        dv = _np.sum(v1[hn:] * v0[:hn] - v1[:hn] * v0[hn:], axis=0)
        flip = _np.repeat((du * dv < 0) & (_np.abs(du) > 0.5) & (_np.abs(dv) > 0.5), 2)
        flip[::2] = False
        if _np.any(flip):
            vh = _np.where(flip[:, None], -vh, vh)
    c = u.T @ R
    # (u^H b times 1/s for the singular values kept; divided by those whose 1/s overflows, subnormal ones; a kept
    # zero (a NaN cutoff) leaves its entry as it is, as LAPACK's dlascl refuses to divide by it)
    sk = _np.where(keep & (s != 0), s, 1.0)
    inv = 1.0 / sk
    y = _np.where(keep[:, None], _np.where(_np.isfinite(inv)[:, None], c * inv[:, None], c / sk[:, None]), 0.0)
    # (a right-hand side with an infinity or a NaN: its x and residual NaN, as LAPACK's)
    bad = ~_np.all(_np.isfinite(R), axis=0) & _np.any(M)
    if cb and not cplx:
        bad = _np.concatenate([bad[:k] | bad[k:]] * 2)
    ts = [0] * c.shape[1]
    for j in range(c.shape[1]):
        if bad[j]:
            continue
        yj = _np.abs(y[:, j])
        if _np.all(_np.isfinite(yj)) and (_np.max(yj, initial=0.0) >= 2.0 ** -900 or not _np.any(c[:, j])):
            continue
        # (quotients out of range: each from its mantissas and exponents, the column scaled by 2^-t, t from its
        # largest quotient (down to 2^960 if larger, up to 1 if smaller), which x's scale then undoes; an x out of
        # range then comes out infinite or a signed zero rather than NaN)
        q = [(_math.frexp(float(c[i, j])), _math.frexp(float(sk[i]))) if keep[i] and c[i, j] else None
             for i in range(c.shape[0])]
        es = [mc[1] - ms[1] for mc, ms in filter(None, q)]
        if not es:
            continue
        e = max(es)
        t = e - 960 if e > 960 else e if e < 0 else 0
        ts[j] = t
        y[:, j] = [_math.ldexp(z[0][0] / z[1][0], z[0][1] - z[1][1] - t) if z else 0.0 for z in q]
    x = vh.T @ y
    x[:, bad] = _np.nan
    if rank == n and m > n:
        # (b - a x, in the scale x was computed in (b's column scaled by 2^-t too); where that isn't finite, or x
        # overflowed, b's part outside a's range, which x doesn't enter. Its sum of squares with each column
        # brought near 1 first, so that neither the squares nor the scales over- or underflow)
        rr, qt, zkept = [], None, bool(_np.any(keep & (s == 0)))
        for j in range(R.shape[1]):
            t = ts[j]
            rj = _ldexp(R[:, j], -t) - M @ x[:, j] if t <= 0 else None
            if zkept:
                # (a kept zero singular value (a NaN cutoff): LAPACK's residual, from its orthogonal transformation)
                qt = qt or _qrtail(M, R, cplx)
                rj, t = qt[j]
            elif rj is None or not _np.all(_np.isfinite(rj)):
                rj, t = R[:, j] - u @ c[:, j], 0
            elif cb:
                # (entries of b - a x within their rounding error, about eps (|b| + |a| |x|), can swamp a small
                # residual (1e200 - 9 (1e200 / 9)): where they make up most of its sum of squares, LAPACK's
                # residual, the part of Q^T b below a's rows (Q from a Householder QR of a), if that is smaller)
                bj = _ldexp(R[:, j], -t)
                noise = _np.abs(rj) <= (M.shape[1] + 2) * eps * (_np.abs(bj) + _np.abs(M) @ _np.abs(x[:, j]))
                s1, s0 = _ssq(rj, t), _ssq(_np.where(noise, rj, 0.0), t)
                if 2 * _ldexp(s0[0], s0[1] - s1[1]) > s1[0]:
                    qt = qt or _qrtail(M, R, cplx)
                    s2 = _ssq(*qt[j])
                    if _ldexp(s2[0], s2[1] - s1[1]) < s1[0]:
                        rj, t = qt[j]
            s1 = _ssq(rj, t)
            rr.append(_np.nan if bad[j] else _ldexp(s1[0], s1[1] - 2 * kr[j]))
        rr = _np.array(rr, dtype=_np.float64)
        resid = rr[:k] + rr[k:] if cb and not cplx else rr
    else:
        resid = _np.zeros(0)
    x = _colldexp(x, [km - j + t for j, t in zip(kr, ts)])
    if cb:
        xr, xi = (x[:n], x[n:]) if cplx else (x[:, :k], x[:, k:])
        # (parts set, not xr + 1j * xi: an infinite imaginary part would make the real part NaN)
        x = _np.empty(xr.shape, dtype=_np.complex128)
        x.real, x.imag = xr, xi
    if vec:
        x = x.ravel()
    rt = _np.float32 if single else _np.float64
    return x.astype((_np.complex64 if single else _np.complex128) if cb else rt), resid.astype(rt), rank, _ldexp(sv, -km).astype(rt)
