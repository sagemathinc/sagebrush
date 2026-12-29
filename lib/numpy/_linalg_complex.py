"""numpy.linalg's eig and eigvals for complex matrices (LAPACK's zlahqr algorithm), svd for them, and lstsq (complex ones
as an equivalent real problem). Its own module, imported by numpy.linalg on the first complex eigvals or svd or the first
lstsq, so that numpy's start doesn't load it."""

import cmath as _cmath
import math as _math

import _numpy as _array_core
import numpy as _np
from numpy.linalg import LinAlgError, SVDResult, _complex_svals, _float, _ldexp, _square, svd


def csvd(a, full_matrices, compute_uv, hermitian):
    """numpy.linalg.svd of complex matrices (complex64 for complex64): the vectors by the packs' kernel
    (engine/algo-linear-svd-dense), the values alone as matrix_rank reads them.  Where a matrix has an infinity NumPy
    gives NaN for the values, and so does this; with vectors, where NumPy's factors are NaN, this is a LinAlgError."""
    if hermitian:
        _square(a)
    if a.ndim < 2:
        raise LinAlgError("%d-dimensional array given. Array must be at least two-dimensional" % a.ndim)
    if not compute_uv:
        if a.size == 0:
            return _np.zeros(a.shape[:-2] + (min(a.shape[-2:]),), dtype=a.real.dtype)
        return _complex_svals(a, bool(hermitian))
    m, n = a.shape[-2:]
    k, lead = min(m, n), a.shape[:-2]
    rows, cols = (m, n) if full_matrices else (k, k)
    if a.size == 0:
        u, vh = _np.zeros(lead + (m, rows), dtype=a.dtype), _np.zeros(lead + (cols, n), dtype=a.dtype)
        # (an empty matrix: bases of the whole spaces)
        u[..., :, :] = _np.eye(m, rows)
        vh[..., :, :] = _np.eye(cols, n)
        return SVDResult(u, _np.zeros(lead + (k,), dtype=a.real.dtype), vh)
    if hermitian:
        # (the matrix of the lower triangle, as NumPy's: neither the entries above the diagonal nor its imaginary part are read)
        low, diagonal = _np.tril(a, -1), _np.diagonal(a, axis1=-2, axis2=-1).real
        a = low + _np.conj(_np.swapaxes(low, -1, -2)) + _np.where(_np.eye(n, dtype=bool), diagonal[..., :, _np.newaxis], 0)
    from _packs import linear_svd_dense as _side
    found = _side.decompose(a, _side.FULL if full_matrices else _side.THIN)
    if found is None:
        raise LinAlgError("SVD did not converge")
    if a.dtype.name == "complex64":
        found = [x.astype(t) for x, t in zip(found, (_np.complex64, _np.float32, _np.complex64))]
    return SVDResult(*found)


def _by_kernel(flat, vectors):
    """[(w, v) or (w,)] of a stack of complex matrices by the compiled kernel, which gives LAPACK's results too; None
    where the loops below are sooner done than it is loaded, or where it can't be (without a connection)"""
    if len(flat) * flat.shape[-1] ** 3 < (1000 if vectors else 2000):
        return None
    try:
        from _packs.eigen_eig_dense import eig
        return [eig(m, right=vectors) for m in flat]
    except (ImportError, RuntimeError):
        return None


def ceigvals(a):
    """The eigenvalues of complex matrices (complex64 for complex64, as NumPy's), as LAPACK's zgeev computes them:
    scaled into range (zlascl), balanced (zgebal), reduced to Hessenberg form (zgehd2), then zlahqr's shifted QR
    algorithm, the eigenvalues stored where they deflate."""
    if a.ndim < 2:
        raise LinAlgError("%d-dimensional array given. Array must be at least two-dimensional" % a.ndim)
    _square(a)
    if not _np.all(_np.isfinite(a)):
        raise LinAlgError("Array must not contain infs or NaNs")
    t = _np.complex64 if a.dtype.name == "complex64" else _np.complex128
    n = a.shape[-1]
    lead = a.shape[:-2]
    if n == 0 or a.size == 0:
        return _np.zeros(lead + (n,), dtype=t)
    flat = a.reshape((-1, n, n))
    out = _np.empty((flat.shape[0], n), dtype=_np.complex128)
    got = _by_kernel(flat, False)
    for i in range(flat.shape[0]):
        if got:
            out[i], = got[i]
            continue
        out[i] = _ceigvals1([[complex(z) for z in row] for row in flat[i].tolist()], n)
    return out.reshape(lead + (n,)).astype(t)


def ceig(a):
    """The eigenvalues and right eigenvectors of complex matrices (complex64 for complex64, as NumPy's), as LAPACK's
    zgeev computes them with its eigenvectors: _ceigvals1's steps keeping their unitary transformations (the Schur
    vectors), then ztrevc's back-substitution in the triangular Schur form, zgebak's undoing of the balancing, and
    each vector scaled to unit 2-norm with its largest entry real."""
    if a.ndim < 2:
        raise LinAlgError("%d-dimensional array given. Array must be at least two-dimensional" % a.ndim)
    _square(a)
    # (its typed buffers admitted before any is made, as numpy.linalg's other operations: the finiteness mask, a
    # contiguous copy, the results in double precision and their casts, a matrix's eigenvectors as an array (none
    # for an empty stack))
    n = a.shape[-1]
    _array_core._admit_work(a.size * 49 + 48 * (a.size // n if n else 0) + (32 * n * n if a.size else 0), "eig")
    if not _np.all(_np.isfinite(a)):
        raise LinAlgError("Array must not contain infs or NaNs")
    t = _np.complex64 if a.dtype.name == "complex64" else _np.complex128
    lead = a.shape[:-2]
    if n == 0 or a.size == 0:
        return _np.zeros(lead + (n,), dtype=t), _np.zeros(lead + (n, n), dtype=t)
    flat = a.reshape((-1, n, n))
    w = _np.empty((flat.shape[0], n), dtype=_np.complex128)
    v = _np.empty((flat.shape[0], n, n), dtype=_np.complex128)
    got = _by_kernel(flat, True)
    for i in range(flat.shape[0]):
        if got:
            w[i], v[i] = got[i]
            continue
        w[i], vi = _ceigvals1([[complex(z) for z in row] for row in flat[i].tolist()], n, True)
        v[i] = _np.array(vi, dtype=_np.complex128)
    return w.reshape(lead + (n,)).astype(t), v.reshape(lead + (n, n)).astype(t)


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


def _ceigvals1(H, n, vectors=False, schur=False):
    """H's eigenvalues; with vectors, (the eigenvalues, the eigenvectors as a list of rows)"""
    abs1 = lambda z: abs(z.real) + abs(z.imag)
    # (with vectors: Z the unitary transformations so far, H's Schur vectors at the end, as zgeev's; swaps the
    # balancing's exchanges)
    Z = [[complex(i == j) for j in range(n)] for i in range(n)] if vectors else None
    swaps = []
    # (zgeev: a matrix whose largest entry is out of [2^-459, 2^459] scaled into it, its eigenvalues scaled back)
    # (the largest modulus by hypot, which is inf where abs() would raise, as LAPACK's zlange)
    anrm = max(_math.hypot(z.real, z.imag) for row in H for z in row)
    cscale = 2.0 ** -459 if 0 < anrm < 2.0 ** -459 else 2.0 ** 459 if anrm > 2.0 ** 459 else None
    if cscale is not None:
        _zlascl(H, anrm, cscale)
    # zgebal: rows and columns isolating an eigenvalue moved out of the active block [lo, hi], then rows and
    # columns scaled by powers of 2 until their norms are near each other
    def exchange(i, j):
        swaps.append((i, j))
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
    noconv = not schur and hi > lo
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
        for r in range(n if vectors else 0):
            sm = sum(Z[r][i + 1 + k] * v[k] for k in range(m))
            for k in range(m):
                Z[r][i + 1 + k] -= tau * sm * v[k].conjugate()
        ct = tau.conjugate()
        for c in range(i + 1, n):
            sm = sum(v[k].conjugate() * H[i + 1 + k][c] for k in range(m))
            # The rank-one update scales the column dot first in GEES.
            # Its rounding can change the phase at QR deflation.
            for k in range(m):
                H[i + 1 + k][c] -= v[k] * (ct * sm) if schur else ct * v[k] * sm
    # LAPACK's zlahqr (eigenvalues only: rows and columns of the active block; with vectors, the whole Schur form,
    # its transformations accumulated in Z)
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
            for j in range(i, (n - 1 if vectors else ihi) + 1):
                H[i][j] *= sc
            for j in range(0 if vectors else ilo, min(n - 1 if vectors else ihi, i + 1) + 1):
                H[j][i] *= sc.conjugate()
            for j in range(n if vectors else 0):
                Z[j][i] *= sc.conjugate()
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
                for j in range(n if vectors else 0):
                    sm = t1 * Z[j][k] + t2 * Z[j][k + 1]
                    Z[j][k] -= sm
                    Z[j][k + 1] -= sm * v2.conjugate()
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
                            for jj in range(n if vectors else 0):
                                Z[jj][j] *= temp.conjugate()
            temp = H[i][i - 1]
            if temp.imag != 0:
                rtemp = abs(temp)
                H[i][i - 1] = complex(rtemp)
                temp = _rdiv(temp, rtemp)
                for jj in range(i + 1, i2 + 1):
                    H[i][jj] *= temp.conjugate()
                for jj in range(i1, i):
                    H[jj][i] *= temp
                for jj in range(n if vectors else 0):
                    Z[jj][i] *= temp
        else:
            raise LinAlgError("Eigenvalues did not converge")
        w[i] = H[i][i]
        kdefl = 0
        i = l - 1
    if schur:
        if cscale is not None:
            _zlascl(H, cscale, anrm)
        for i, j in reversed(swaps):
            Z[i], Z[j] = Z[j], Z[i]
        return _np.array(H), _np.array(Z)
    if cscale is not None:
        _zlascl([w], cscale, anrm)
    if not vectors:
        return w
    # ztrevc: for each eigenvalue T[ki][ki] of the triangular T (H now), the solution of (T - T[ki][ki]) x = 0 with
    # x[ki] = 1 by back-substitution (a diagonal entry smaller than smin replaced by smin), Z x, scaled to a
    # largest entry (by |re| + |im|) of 1. x is scaled down only where it would overflow, as zlatrs scales its
    # right-hand side: before a quotient that would exceed big (a tiny or replaced diagonal entry), and before an
    # update whose growth (x[k] times its column's norm) would; otherwise its small entries would underflow
    smlnum = _SAFMIN * (n / _ULP)
    big = _ULP / _SAFMIN
    V = [[0j] * n for _ in range(n)]
    for ki in range(n - 1, -1, -1):
        lam = H[ki][ki]
        smin = max(_ULP * abs1(lam), smlnum)
        x = [-H[k][ki] for k in range(ki)] + [1 + 0j]

        def rescale(f):
            for j in range(ki + 1):
                x[j] = complex(x[j].real * f, x[j].imag * f)
        for k in range(ki - 1, -1, -1):
            d = H[k][k] - lam
            if abs1(d) < smin:
                d = complex(smin)
            ad = abs1(d)
            if ad < 1 and abs1(x[k]) > ad * big:
                rescale(ad * big / abs1(x[k]))
            x[k] = _zladiv(x[k], d)
            xk, cn = abs1(x[k]), sum(abs1(H[j][k]) for j in range(k))
            if k and xk * cn > big - max(abs1(x[j]) for j in range(k)):
                rescale(0.5 / xk if xk > 1 else 0.5)
            for j in range(k):
                x[j] -= H[j][k] * x[k]
        col = [sum(Z[r][k] * x[k] for k in range(ki + 1)) for r in range(n)]
        emax = max(abs1(z) for z in col)
        for r in range(n):
            V[r][ki] = _rdiv(col[r], emax)
    # zgebak: the balancing's scaling, then its exchanges in reverse order
    for i in range(lo, hi + 1):
        V[i] = [complex(z.real * scale[i], z.imag * scale[i]) for z in V[i]]
    for i, j in reversed(swaps):
        V[i], V[j] = V[j], V[i]
    # zgeev: each vector scaled to unit 2-norm, then by the phase making its largest entry (the first) real
    for c in range(n):
        nrm = _nrm2([q for r in range(n) for q in (V[r][c].real, V[r][c].imag)])
        for r in range(n):
            V[r][c] = _rdiv(V[r][c], nrm)
        sq = [V[r][c].real ** 2 + V[r][c].imag ** 2 for r in range(n)]
        k = sq.index(max(sq))
        ph = _rdiv(V[k][c].conjugate(), _math.sqrt(sq[k]))
        for r in range(n):
            V[r][c] *= ph
        V[k][c] = complex(V[k][c].real)
    return w, V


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


@_np._quiet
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
    single = a.dtype.name in ("float32", "complex64") and b.dtype.name in ("float32", "complex64")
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
    u, s, vh = svd(M, full_matrices=False)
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
