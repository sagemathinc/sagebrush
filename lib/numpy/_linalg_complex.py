"""numpy.linalg for complex matrices: eigvals (LAPACK's zlahqr algorithm) and lstsq (an equivalent real
problem). Its own module, imported by numpy.linalg on the first complex call, so that numpy's start doesn't
load it."""

import cmath as _cmath
import math as _math

import numpy as _np
from numpy.linalg import LinAlgError, _colldexp, _colscaled, _float, _ldexp, _scaled, _square, svd


def ceigvals(a):
    """The eigenvalues of complex matrices (complex64 for complex64, as NumPy's), as LAPACK's zgeev computes them:
    scaled into range (zlascl), balanced (zgebal), reduced to Hessenberg form (zgehd2), then zlahqr's shifted QR
    algorithm, the eigenvalues stored where they deflate."""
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
        cfrom1, cto1 = cfrom * small, cto / big
        if abs(cfrom1) > abs(cto) and cto != 0:
            mul, cfrom = small, cfrom1
        elif abs(cto1) > abs(cfrom):
            mul, cto = big, cto1
        else:
            mul, done = cto / cfrom, True
        for row in rows:
            for k in range(len(row)):
                row[k] *= mul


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


def _ceigvals1(H, n):
    abs1 = lambda z: abs(z.real) + abs(z.imag)
    # (zgeev: a matrix whose largest entry is out of [2^-459, 2^459] scaled into it, its eigenvalues scaled back)
    anrm = max(abs(z) for row in H for z in row)
    cscale = 2.0 ** -459 if 0 < anrm < 2.0 ** -459 else 2.0 ** 459 if anrm > 2.0 ** 459 else None
    if cscale is not None:
        _zlascl(H, anrm, cscale)
    # zgebal: rows and columns isolating an eigenvalue moved out of the active block [lo, hi], then rows and
    # columns scaled by powers of 2 until their norms are near each other
    def exchange(i, j):
        for row in H:
            row[i], row[j] = row[j], row[i]
        H[i], H[j] = H[j], H[i]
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
        ct = tau.conjugate()
        for c in range(i + 1, n):
            sm = sum(v[k].conjugate() * H[i + 1 + k][c] for k in range(m))
            for k in range(m):
                H[i + 1 + k][c] -= ct * v[k] * sm
    # LAPACK's zlahqr (eigenvalues only: rows and columns of the active block)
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
            temp = H[i][i - 1]
            if temp.imag != 0:
                rtemp = abs(temp)
                H[i][i - 1] = complex(rtemp)
                temp = _rdiv(temp, rtemp)
                for jj in range(i + 1, i2 + 1):
                    H[i][jj] *= temp.conjugate()
                for jj in range(i1, i):
                    H[jj][i] *= temp
        else:
            raise LinAlgError("Eigenvalues did not converge")
        w[i] = H[i][i]
        kdefl = 0
        i = l - 1
    if cscale is not None:
        _zlascl([w], cscale, anrm)
    return w


def clstsq(a, b, rcond):
    """lstsq with complex a or b, as LAPACK's zgelsd: for a real a, a real problem for b's real and imaginary parts
    together; for a complex a, the real problem [[Re a, -Im a], [Im a, Re a]] [Re x; Im x] = [Re b; Im b], whose
    singular values are a's, each twice, kept or dropped in pairs (so that x stays linear in b)."""
    vec = b.ndim == 1
    B = b.reshape(-1, 1) if vec else b
    for t in (a, B):
        if t.ndim != 2:
            raise LinAlgError("%d-dimensional array given. Array must be two-dimensional" % t.ndim)
    m, n = a.shape
    if B.shape[0] != m:
        raise LinAlgError("Incompatible dimensions")
    single = a.dtype in (_np.float32, _np.complex64) and b.dtype in (_np.float32, _np.complex64)
    # (computed in double precision, single too, as NumPy's: its machine precision)
    eps = _np.finfo(_np.float64).eps
    if rcond is None:
        rcond = eps * max(m, n)
    if not 0 < rcond < 1:
        rcond = eps
    if not _np.all(_np.isfinite(a)):
        raise LinAlgError("SVD did not converge in Linear Least Squares")
    k = B.shape[1]
    br, bi = _float(B.real), _float(B.imag)
    cplx = a.dtype.kind == "c"
    if cplx:
        ar, ai = _float(a.real), _float(a.imag)
        M = _np.concatenate([_np.concatenate([ar, -ai], axis=1), _np.concatenate([ai, ar], axis=1)], axis=0)
        R = _np.concatenate([br, bi], axis=0)
    else:
        M, R = _float(a), _np.concatenate([br, bi], axis=1)
    # (the matrix and each right-hand side scaled into range: exact, and undone on x and the residuals)
    M, km = _scaled(M)
    R, kr = _colscaled(R)
    u, s, vh = svd(M, full_matrices=False)
    sv = s[::2] if cplx else s
    keep = sv > rcond * (sv.max() if sv.size else 0.0)
    rank = _np.int32(_np.sum(keep))
    if cplx:
        keep = _np.repeat(keep, 2)
    sinv = _np.where(keep, 1.0 / _np.where(keep, s, 1.0), 0.0)
    x = vh.T @ (sinv[:, None] * (u.T @ R))
    if rank == n and m > n:
        r = R - M @ x
        rr = _colldexp(_np.sum(r * r, axis=0)[None, :], [-2 * j for j in kr])[0]
        resid = rr if cplx else rr[:k] + rr[k:]
    else:
        resid = _np.zeros(0)
    x = _colldexp(x, [km - j for j in kr])
    xr, xi = (x[:n], x[n:]) if cplx else (x[:, :k], x[:, k:])
    # (parts set, not xr + 1j * xi: an infinite imaginary part would make the real part NaN)
    x = _np.empty(xr.shape, dtype=_np.complex128)
    x.real, x.imag = xr, xi
    if vec:
        x = x.ravel()
    rt = _np.float32 if single else _np.float64
    return x.astype(_np.complex64 if single else _np.complex128), resid.astype(rt), rank, _ldexp(sv, -km).astype(rt)
