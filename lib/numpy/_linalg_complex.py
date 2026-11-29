"""numpy.linalg for complex matrices: eigvals (LAPACK's zlahqr algorithm) and lstsq (an equivalent real
problem). Its own module, imported by numpy.linalg on the first complex call, so that numpy's start doesn't
load it."""

import cmath as _cmath
import math as _math

import numpy as _np
from numpy.linalg import LinAlgError, _float, _square, lstsq


def ceigvals(a):
    """The eigenvalues of complex matrices (complex64 for complex64, as NumPy's): balanced (permuted and scaled, as
    real matrices are), reduced to Hessenberg form by Householder reflections, then the shifted QR algorithm with Givens
    rotations (as LAPACK's zlahqr without the Schur form), its eigenvalues stored where they deflate, as LAPACK
    stores them."""
    if a.ndim < 2:
        raise LinAlgError("%d-dimensional array given. Array must be at least two-dimensional" % a.ndim)
    _square(a)
    if not _np.all(_np.isfinite(a)):
        raise LinAlgError("Array must not contain infs or NaNs")
    t = _np.complex64 if a.dtype == _np.complex64 else _np.complex128
    n = a.shape[-1]
    lead = a.shape[:-2]
    if n == 0 or a.size == 0:
        return _np.zeros(lead + (n,), dtype=t)
    flat = a.reshape((-1, n, n))
    out = _np.empty((flat.shape[0], n), dtype=_np.complex128)
    for i in range(flat.shape[0]):
        out[i] = _ceigvals1([[complex(z) for z in row] for row in flat[i].tolist()], n)
    return out.reshape(lead + (n,)).astype(t)


def _ceigvals1(H, n):
    abs1 = lambda z: abs(z.real) + abs(z.imag)
    # balance, as the real case's (src/runtime/numpy_linalg.ts balance): rows and columns isolating an eigenvalue
    # moved out of the active block, then rows and columns scaled by powers of 2 until their off-diagonal norms
    # are near each other
    def exchange(i, j):
        for row in H:
            row[i], row[j] = row[j], row[i]
        H[i], H[j] = H[j], H[i]
    lo, hi = 0, n - 1
    found = True
    while found and hi > 0:
        found = False
        for j in range(hi, -1, -1):
            if all(k == j or H[j][k] == 0 for k in range(lo, hi + 1)):
                exchange(j, hi)
                hi -= 1
                found = True
                break
    found = True
    while found and lo < hi:
        found = False
        for j in range(lo, hi + 1):
            if all(k == j or H[k][j] == 0 for k in range(lo, hi + 1)):
                exchange(j, lo)
                lo += 1
                found = True
                break
    D = [1.0] * n
    again, sweep = True, 0
    while again and sweep < 100:
        again, sweep = False, sweep + 1
        for i in range(lo, hi + 1):
            c = sum(abs1(H[j][i]) for j in range(lo, hi + 1) if j != i)
            r = sum(abs1(H[i][j]) for j in range(lo, hi + 1) if j != i)
            if c == 0.0 or r == 0.0:
                continue
            g, f, s = r / 2.0, 1.0, c + r
            while c < g and f < 2.0 ** 1000:
                f, c = f * 2.0, c * 4.0
            g = r * 2.0
            while c >= g and f > 2.0 ** -1000:
                f, c = f / 2.0, c / 4.0
            if f == 1.0 or (c + r) / f >= 0.95 * s or not 2.0 ** -500 <= D[i] * f <= 2.0 ** 500:
                continue
            D[i] *= f
            again = True
            for j in range(n):
                if j != i:
                    H[i][j] /= f
                    H[j][i] *= f
    # Hessenberg form (a column already zero below the subdiagonal is left alone)
    for k in range(n - 2):
        x = [H[i][k] for i in range(k + 1, n)]
        if all(z == 0 for z in x[1:]):
            continue
        alpha = _math.sqrt(sum(abs(z) ** 2 for z in x))
        v = list(x)
        v[0] += (x[0] / abs(x[0]) if x[0] != 0 else 1.0) * alpha
        vv = sum(abs(z) ** 2 for z in v)
        for j in range(k, n):
            f = 2.0 * sum(v[i].conjugate() * H[k + 1 + i][j] for i in range(len(v))) / vv
            for i in range(len(v)):
                H[k + 1 + i][j] -= f * v[i]
        for i in range(n):
            f = 2.0 * sum(H[i][k + 1 + j] * v[j] for j in range(len(v))) / vv
            for j in range(len(v)):
                H[i][k + 1 + j] -= f * v[j].conjugate()
        for i in range(k + 2, n):
            H[i][k] = 0j
    # LAPACK's zlahqr (eigenvalues only: rows and columns of the active block)
    w = [0j] * n
    for i in list(range(lo)) + list(range(hi + 1, n)):
        w[i] = H[i][i]
    ilo, ihi = lo, hi
    for i in range(ilo + 1, ihi + 1):
        # (real subdiagonal entries)
        if H[i][i - 1].imag != 0:
            sc = H[i][i - 1] / abs1(H[i][i - 1])
            sc = sc.conjugate() / abs(sc)
            H[i][i - 1] = complex(abs(H[i][i - 1]))
            for j in range(i, ihi + 1):
                H[i][j] *= sc
            for j in range(ilo, min(ihi, i + 1) + 1):
                H[j][i] *= sc.conjugate()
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
            i1, i2 = l, i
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
                    y = s * _cmath.sqrt((x / s) ** 2 + (u / s) ** 2)
                    if sx > 0 and (x / sx).real * y.real + (x / sx).imag * y.imag < 0:
                        y = -y
                    t = t - u * (u / (x + y))
            # (two consecutive small subdiagonal entries)
            m = i - 1
            while m > l:
                h11, h22 = H[m][m], H[m + 1][m + 1]
                h11s = h11 - t
                h21 = H[m + 1][m].real
                s = abs1(h11s) + abs(h21)
                h11s, h21 = h11s / s, h21 / s
                v = [h11s, complex(h21)]
                h10 = H[m][m - 1].real
                if abs(h10) * abs(h21) <= ulp * (abs1(h11s) * (abs1(h11) + abs1(h22))):
                    break
                m -= 1
            else:
                h11s = H[l][l] - t
                s = abs1(h11s) + abs(H[l + 1][l].real)
                v = [h11s / s, complex(H[l + 1][l].real / s)]
            # (the single-shift QR step)
            for k in range(m, i):
                if k > m:
                    v = [H[k][k - 1], H[k + 1][k - 1]]
                v0, t1 = _zlarfg2(v[0], v[1])
                if k > m:
                    H[k][k - 1] = v0
                    H[k + 1][k - 1] = 0j
                v2 = v[1] if t1 == 0 else v[1] / (v[0] - v0)
                t2 = (t1 * v2).real
                for j in range(k, i2 + 1):
                    sm = t1.conjugate() * H[k][j] + t2 * H[k + 1][j]
                    H[k][j] -= sm
                    H[k + 1][j] -= sm * v2
                for j in range(i1, min(k + 2, i) + 1):
                    sm = t1 * H[j][k] + t2 * H[j][k + 1]
                    H[j][k] -= sm
                    H[j][k + 1] -= sm * v2.conjugate()
                if k == m and m > l:
                    temp = 1 - t1
                    temp = temp / abs(temp)
                    H[m + 1][m] *= temp.conjugate()
                    if m + 2 <= i:
                        H[m + 2][m + 1] *= temp
                    for j in range(m, i + 1):
                        if j != m + 1:
                            for jj in range(j + 1, i2 + 1):
                                H[j][jj] *= temp
                            for jj in range(i1, j):
                                H[jj][j] *= temp.conjugate()
            temp = H[i][i - 1]
            if temp.imag != 0:
                rtemp = abs(temp)
                H[i][i - 1] = complex(rtemp)
                temp = temp / rtemp
                for jj in range(i + 1, i2 + 1):
                    H[i][jj] *= temp.conjugate()
                for jj in range(i1, i):
                    H[jj][i] *= temp
        else:
            raise LinAlgError("Eigenvalues did not converge")
        w[i] = H[i][i]
        kdefl = 0
        i = l - 1
    return w


def _zlarfg2(alpha, x):
    """LAPACK's zlarfg for a vector of 2, (alpha, x): (beta, tau), the reflector's v2 being x / (alpha - beta)"""
    if x == 0 and alpha.imag == 0:
        return alpha, 0j
    beta = -_math.copysign(_math.sqrt(alpha.real ** 2 + alpha.imag ** 2 + abs(x) ** 2), alpha.real)
    return complex(beta), complex((beta - alpha.real) / beta, -alpha.imag / beta)


def clstsq(a, b, rcond):
    """lstsq with complex a or b, from real least squares problems: for a real a, one for each of b's real and
    imaginary parts; for a complex a, the real problem [[Re a, -Im a], [Im a, Re a]] [Re x; Im x] = [Re b; Im b],
    whose singular values are a's, each twice, and whose minimum norm solution is x's (an exact equivalence)."""
    if a.ndim != 2:
        raise LinAlgError("%d-dimensional array given. Array must be two-dimensional" % a.ndim)
    m, n = a.shape
    if rcond is None:
        rcond = _np.finfo(_np.float64).eps * max(m, n)
    vec = b.ndim == 1
    B = b.reshape(-1, 1) if vec else b
    k = B.shape[1]
    br, bi = _float(B.real), _float(B.imag)
    if a.dtype.kind != "c":
        x, resid, rank, s = lstsq(a, _np.concatenate([br, bi], axis=1), rcond)
        x = x[:, :k] + 1j * x[:, k:]
        if resid.size:
            resid = resid[:k] + resid[k:]
    else:
        ar, ai = _float(a.real), _float(a.imag)
        M = _np.concatenate([_np.concatenate([ar, -ai], axis=1), _np.concatenate([ai, ar], axis=1)], axis=0)
        x, resid, rank, s = lstsq(M, _np.concatenate([br, bi], axis=0), rcond)
        x = x[:n] + 1j * x[n:]
        rank = _np.int32(rank // 2)
        s = _np.sort(s)[::-1][::2].copy()
    if vec:
        x = x.ravel()
    return x, resid, rank, s
