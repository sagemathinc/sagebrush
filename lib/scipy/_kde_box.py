"""Normal rectangle probabilities for gaussian_kde.integrate_box.

Adapted from SciPy 1.18.1, stats/_qmvnt.py, _qmvnt_cy.pyx and
xsf/stats.h (bivariate_normal_cdf). See also NOTICE.md.
"""
# Copyright (C) 2013, Alan Genz,  All rights reserved.
# Python implementation is copyright (C) 2022, Robert Kern,  All rights
# reserved.

# Redistribution and use in source and binary forms, with or without
# modification, are permitted provided the following conditions are met:
#   1. Redistributions of source code must retain the above copyright
#      notice, this list of conditions and the following disclaimer.
#   2. Redistributions in binary form must reproduce the above copyright
#      notice, this list of conditions and the following disclaimer in
#      the documentation and/or other materials provided with the
#      distribution.
#   3. The contributor name(s) may not be used to endorse or promote
#      products derived from this software without specific prior
#      written permission.
# THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
# "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
# LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS
# FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE
# COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT,
# INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING,
# BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS
# OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
# ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR
# TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF USE
# OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.


import math
import numpy as np
from scipy.special import ndtr, ndtri


# Gauss-Legendre nodes and weights for the bivariate normal upper tail.
_GL6 = (
    (0.9324695142031522, 0.1713244923791705),
    (0.6612093864662647, 0.3607615730481384),
    (0.2386191860831970, 0.4679139345726904),
)
_GL12 = (
    (0.9815606342467191, 0.04717533638651177),
    (0.9041172563704750, 0.1069393259953183),
    (0.7699026741943050, 0.1600783285433464),
    (0.5873179542866171, 0.2031674267230659),
    (0.3678314989981802, 0.2334925365383547),
    (0.1252334085114692, 0.2491470458134029),
)
_GL20 = (
    (0.9931285991850949, 0.01761400713915212),
    (0.9639719272779138, 0.04060142980038694),
    (0.9122344282513259, 0.06267204833410906),
    (0.8391169718222188, 0.08327674157670475),
    (0.7463319064601508, 0.1019301198172404),
    (0.6360536807265150, 0.1181945319615184),
    (0.5108670019508271, 0.1316886384491766),
    (0.3737060887154196, 0.1420961093183821),
    (0.2277858511416451, 0.1491729864726037),
    (0.07652652113349733, 0.1527533871307259),
)


def _bvnu(h, k, r):
    if h == math.inf or k == math.inf:
        return 0.0
    if h == -math.inf:
        return ndtr(-k)
    if k == -math.inf:
        return ndtr(-h)
    if r == 0:
        return ndtr(-h) * ndtr(-k)

    rule = _GL6 if abs(r) < 0.3 else _GL12 if abs(r) < 0.75 else _GL20
    tp = 2 * math.pi
    hk = h * k
    p = 0.0
    if abs(r) < 0.925:
        hs = (h*h + k*k) / 2
        angle = math.asin(r) / 2
        for x, w in rule:
            for t in (1 - x, 1 + x):
                sn = math.sin(angle * t)
                p += math.exp((sn*hk - hs) / (1 - sn*sn)) * w
        p = p * angle / tp + ndtr(-h) * ndtr(-k)
    else:
        # Expand about perfect correlation to avoid the singular endpoint.
        if r < 0:
            k, hk = -k, -hk
        if abs(r) < 1:
            a2, b2 = 1 - r*r, (h - k)**2
            a, b = math.sqrt(a2), math.sqrt(b2)
            c, d = (4 - hk) / 8, (12 - hk) / 80
            exponent = -(b2/a2 + hk) / 2
            if exponent > -100:
                p = a * math.exp(exponent) * (1 - c*(b2-a2)*(1-d*b2)/3 + c*d*a2*a2)
            if hk > -100:
                sp = math.sqrt(tp) * ndtr(-b/a)
                p -= math.exp(-hk/2) * sp * b * (1 - c*b2*(1-d*b2)/3)
            a /= 2
            total = 0.0
            for x, w in rule:
                for t in (1 - x, 1 + x):
                    xs = (a*t)**2
                    exponent = -(b2/xs + hk) / 2
                    if exponent > -100:
                        rs = math.sqrt(1 - xs)
                        ep = math.exp(-hk/2 * xs / (1 + rs)**2) / rs
                        total += w * math.exp(exponent) * (1 + c*xs*(1 + 5*d*xs) - ep)
            p = (a * total - p) / tp
        if r > 0:
            p += ndtr(-max(h, k))
        elif h >= k:
            p = -p
        else:
            p = (ndtr(k) - ndtr(h) if h < 0 else ndtr(-h) - ndtr(-k)) - p
    return max(0.0, min(1.0, p))


def _real_fft(x):
    # scipy.fft.fft selects a real transform for real input.
    half = np.fft.rfft(x)
    return np.concatenate((half, half[-1 if len(x) % 2 else -2:0:-1].conj()))


def _lattice(dim, size):
    # Round down to a prime, then find its first primitive root.
    # SciPy's prime sieve always includes 2 and 3, even for tiny batches.
    p = max(3, size)
    while p > 1 and any(p % k == 0 for k in range(2, math.isqrt(p) + 1)):
        p -= 1
    factors = []
    m = p - 1
    for k in range(2, math.isqrt(m) + 1):
        if m % k == 0:
            factors.append(k)
            while m % k == 0:
                m //= k
    if m > 1:
        factors.append(m)
    g = 2
    while any(pow(g, (p - 1) // k, p) == 1 for k in factors):
        g += 1

    # Fast component-by-component construction from _cbc_lattice.
    m = (p - 1) // 2
    perm = np.ones(m, dtype=int)
    for j in range(1, m):
        perm[j] = (g * perm[j-1]) % p
    perm = np.minimum(p - perm, perm)
    pn = perm / p
    c = pn*pn - pn + 1.0/6
    fc = _real_fft(c)
    z = np.arange(1, dim + 1)
    q, w = 1, 0
    for s in range(1, dim):
        reordered = np.concatenate((c[:w+1][::-1], c[w+1:][::-1]))
        q = q * (1 + 0.8**max(0, s-2) * reordered)
        w = np.fft.ifft(fc * _real_fft(q)).real.argmin()
        z[s] = perm[w]
    return z / p, p


def _permuted_cholesky(cov, lo, hi):
    # Pivot on the smallest conditional probability at each step.
    sd = np.sqrt(np.diag(cov))
    lo, hi = lo / sd, hi / sd
    a = cov / sd / sd[:, None]
    n = len(a)
    y = np.zeros(n)
    tol = 1e-10
    for k in range(n):
        pivot, scale, mass = k, 0.0, 1.0
        for i in range(k, n):
            if a[i, i] > tol:
                ci = np.sqrt(a[i, i])
                shift = a[i, :k] @ y[:k] if k else 0.0
                l, h = (lo[i] - shift) / ci, (hi[i] - shift) / ci
                delta = ndtr(h) - ndtr(l)
                if delta <= mass:
                    pivot, scale, mass, left, right = i, ci, delta, l, h
        if pivot != k:
            a[[k, pivot]] = a[[pivot, k]]
            a[:, [k, pivot]] = a[:, [pivot, k]]
            lo[[k, pivot]] = lo[[pivot, k]]
            hi[[k, pivot]] = hi[[pivot, k]]
        if scale <= (k + 1)*tol:
            a[k:, k] = 0
            y[k] = (lo[k] + hi[k]) / 2
            continue
        a[k+1:, k] /= scale
        col = a[k+1:, k]
        a[k+1:, k+1:] -= col[:, None] * col
        if mass > tol:
            y[k] = (math.exp(-left*left/2) - math.exp(-right*right/2)) / (math.sqrt(2*math.pi)*mass)
        else:
            y[k] = right if left < -10 else left if right > 10 else (left + right) / 2
        a[k, :k] /= scale
        a[k, k] = 1
        lo[k] /= scale
        hi[k] /= scale
    return a, lo, hi


def _qmvn(cho, lo, hi, q, p, rng):
    n = len(cho)
    shifts = rng.random((10, n))
    indices = np.arange(1, p + 1)
    c0 = ndtr(lo[0])
    delta0 = ndtr(hi[0]) - c0
    prob = variance = 0.0
    y = np.empty((n - 1, p))
    for j in range(10):
        c, delta, product = c0, delta0, delta0
        for i in range(1, n):
            # Randomly shifted lattice with the tent transform.
            z = q[i-1] * indices + shifts[j, i]
            u = np.abs(2 * (z - np.floor(z)) - 1)
            y[i-1] = np.clip(ndtri(c + u*delta), -1e100, 1e100)
            s = cho[i, :i] @ y[:i]
            c = ndtr((lo[i] - s) / cho[i, i])
            delta = ndtr((hi[i] - s) / cho[i, i]) - c
            product = product * delta
        diff = (np.mean(product) - prob) / (j + 1)
        prob += diff
        variance = (j - 1) * variance / (j + 1) + diff*diff
    return prob, 3 * math.sqrt(variance)


def _box(cov, low, high, maxpts, rng):
    n = len(cov)
    # multivariate_normal.cdf rejects a numerically singular covariance.
    eigen = np.linalg.eigvalsh(cov)
    if eigen[0] <= 1e6 * np.finfo(float).eps * eigen[-1]:
        raise np.linalg.LinAlgError("When `allow_singular is False`, the input matrix must be symmetric positive definite.")
    if n == 1:
        sd = np.sqrt(cov[0, 0])
        return np.squeeze(ndtr(high / sd) - ndtr(low / sd))
    limit = maxpts or 1000000*n
    sd = np.sqrt(np.diag(cov))
    result = np.empty(len(low))
    lattices = {}
    for i in range(len(low)):
        lo, hi = low[i], high[i]
        if np.isnan(lo).any() or np.isnan(hi).any():
            result[i] = math.nan  # (not the 0, or 1, that a comparison with NaN leaves)
            continue
        sign = (-1)**int(np.sum(hi < lo))
        lo, hi = np.minimum(lo, hi), np.maximum(lo, hi)
        if n == 2:
            r = cov[0, 1] / (sd[0] * sd[1])
            x, y = lo / sd
            u, v = hi / sd
            p = _bvnu(x, y, r) - _bvnu(u, y, r) - _bvnu(x, v, r) + _bvnu(u, v, r)
            prob = max(0.0, min(1.0, p))
        else:
            cho, a, b = _permuted_cholesky(cov, lo, hi)
            # _qauto: pool successive ten-batch estimates by inverse variance.
            size = min(limit, n*1000)
            prob, error, used = 0.0, 1.0, 0
            while error > 1e-5 and used < limit:
                size = round(math.sqrt(2) * size)
                if size not in lattices:
                    lattices[size] = _lattice(n - 1, max(size // 10, 1))
                q, count = lattices[size]
                value, se = _qmvn(cho, a, b, q, count, rng)
                used += count * 10
                weight = 1 / (1 + (se / error)**2)
                prob += weight * (value - prob)
                error = math.sqrt(weight) * se
        result[i] = sign * prob
    return result
