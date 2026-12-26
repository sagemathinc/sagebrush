"""Implicitly restarted Lanczos and Arnoldi for scipy.sparse.linalg.

Adapted from SciPy 1.18.1's arnaud (ARPACK) drivers, see NOTICE.md.
The operator is a Python callable, so reverse communication becomes a
direct call. Only the projected problem is factored on each restart.
"""

import math
import numpy as np
from scipy import linalg
from ._operator import _unsupported


def _schur_order(H, roots, eps):
    """Deflation order of a real Hessenberg matrix (LAPACK DLAHQR).

    A general dense eigensolver balances and reduces its input first.
    Even on an already Hessenberg input this can change which root
    deflates next. Match the resulting blocks to the projected pairs.
    """
    h = H.tolist()
    n = len(h)
    small = np.finfo(H.dtype).tiny * (n / eps)
    w = [0j] * n
    end = n - 1
    steps = 0
    while end >= 0:
        lo = end
        while lo > 0:
            sub = abs(h[lo][lo-1])
            if sub <= small:
                break
            a, d = h[lo-1][lo-1], h[lo][lo]
            scale = abs(a) + abs(d)
            if scale == 0:
                if lo >= 2:
                    scale += abs(h[lo-1][lo-2])
                if lo < end:
                    scale += abs(h[lo+1][lo])
            if sub <= eps * scale:
                # Ahues-Tisseur deflation test for nonnormal matrices.
                sup = abs(h[lo-1][lo])
                ab, ba = max(sup, sub), min(sup, sub)
                aa, bb = max(abs(d), abs(a-d)), min(abs(d), abs(a-d))
                s = aa + ab
                if ba * (ab / s) <= max(small, eps * (bb * (aa / s))):
                    break
            lo -= 1
        if lo == end:
            w[end] = h[end][end]
            end -= 1
            steps = 0
            continue
        a, b = h[end-1][end-1], h[end-1][end]
        c, d = h[end][end-1], h[end][end]
        if lo == end - 1:
            p = (a - d) / 2
            disc = p * p + b * c
            if disc < 0:
                w[end-1] = complex((a+d)/2, math.sqrt(-disc))
                w[end] = w[end-1].conjugate()
            else:
                z = p + math.copysign(math.sqrt(disc), p)
                w[end-1], w[end] = d + z, d - (b / z) * c if z else d
            end -= 2
            steps = 0
            continue
        steps += 1
        if steps > 30 * max(10, n):
            _unsupported("nonconverging Arnoldi Schur form")
        if steps % 20 == 0:
            s = abs(c) + abs(h[end-1][end-2])
            a = d = d + .75 * s
            b, c = -.4375 * s, s
        elif steps % 10 == 0:
            s = abs(h[lo+1][lo]) + abs(h[lo+2][lo+1])
            a = d = h[lo][lo] + .75 * s
            b, c = -.4375 * s, s
        s = abs(a) + abs(b) + abs(c) + abs(d)
        a, b, c, d = a/s, b/s, c/s, d/s
        mid = (a + d) / 2
        det = (a - mid) * (d - mid) - b * c
        delta = math.sqrt(abs(det))
        if det >= 0:
            mu, imag = mid * s, delta * s
        else:
            # Use the real root closest to the trailing diagonal twice.
            x, y = mid + delta, mid - delta
            mu, imag = (x if abs(x-d) <= abs(y-d) else y) * s, 0.
        # Start the Francis step where two consecutive subdiagonal
        # entries are negligible, or at the top of the active block.
        for m in range(end - 2, lo - 1, -1):
            a, b = h[m][m], h[m][m+1]
            c, d = h[m+1][m], h[m+1][m+1]
            s = abs(a-mu) + imag + abs(c)
            t = c / s
            x = t*b + (a-mu)*((a-mu)/s) + imag*(imag/s)
            y = t*(a+d-mu-mu)
            z = t*h[m+2][m+1]
            s = abs(x) + abs(y) + abs(z)
            if s == 0:
                _unsupported("singular Arnoldi QR step")
            x, y, z = x/s, y/s, z/s
            if m == lo or abs(h[m][m-1]) * (abs(y)+abs(z)) <= eps*abs(x)*(abs(a)+abs(d)+abs(h[m+2][m+2])):
                break
        for j in range(m, end):
            three = j + 1 < end
            if j > m:
                x, y = h[j][j-1], h[j+1][j-1]
                z = h[j+2][j-1] if three else 0.
            norm = math.hypot(y, z)
            if norm == 0:
                continue
            beta = -math.copysign(math.hypot(x, norm), x)
            tau = (beta-x) / beta
            scale = 1 / (x-beta)
            y, z = y*scale, z*scale
            t2, t3 = tau*y, tau*z
            if j > m:
                h[j][j-1], h[j+1][j-1] = beta, 0.
                if three:
                    h[j+2][j-1] = 0.
            elif m > lo:
                h[j][j-1] *= 1 - tau
            for i in range(j, end+1):
                dot = h[j][i] + y*h[j+1][i]
                if three:
                    dot += z*h[j+2][i]
                    h[j+2][i] -= dot*t3
                h[j][i] -= dot*tau
                h[j+1][i] -= dot*t2
            for i in range(lo, min(end+1, j+4)):
                row = h[i]
                dot = row[j] + y*row[j+1]
                if three:
                    dot += z*row[j+2]
                    row[j+2] -= dot*t3
                row[j] -= dot*tau
                row[j+1] -= dot*t2

    left = list(range(n))
    values = roots.tolist()
    order = []
    for x in w:
        j = min(left, key=lambda i: abs(values[i] - x))
        left.remove(j)
        order.append(j)
    if not np.allclose(roots[order], np.array(w)):
        _unsupported("inconsistent Arnoldi Schur blocks")
    return order


def _extract_order(H, z, idx, eps):
    """Reject a Schur order sensitive to rounding of the QR deflation test.

    A symmetric projection in the nonsymmetric driver can deflate at
    either end of the spectrum. Check the selected blocks on both sides
    of the accumulated roundoff in a column of the projection.
    """
    order = [i for i in _schur_order(H, z, eps) if i in idx]
    if np.allclose(H, H.T):
        n = len(H)
        # A scalar translation leaves the exact Francis shifts and
        # vectors unchanged. It also probes rounding of the shift itself.
        delta = n * eps * np.linalg.norm(H, 1)
        for threshold, shift in ((n * eps, 0.), (eps / n, 0.), (eps, delta), (eps, -delta)):
            shifted = H + shift * np.eye(n) if shift else H
            other = [i for i in _schur_order(shifted, z + shift, threshold) if i in idx]
            if other != order:
                _unsupported("roundoff-sensitive real Arnoldi extraction order")
    return order


def _lanczos_shifts(H, shifts, eps):
    """DSAPPS. Chase one bulge through each unreduced tridiagonal block."""
    n = len(H)
    d = np.diag(H).tolist()
    e = np.diag(H, -1).tolist()
    q = np.eye(n).tolist()  # accumulate Q by columns
    for step, shift in enumerate(shifts.tolist()):
        lo = 0
        while lo < n-1:
            hi = lo
            while hi < n-1 and e[hi] > eps * (abs(d[hi]) + abs(d[hi+1])):
                hi += 1
            if hi < n-1:
                e[hi] = 0.
            if lo < hi:
                f, g = d[lo] - shift, e[lo]
                for j in range(lo, hi):
                    r = math.hypot(f, g)
                    c, s = (f/r, g/r) if r else (1., 0.)
                    if j > lo:
                        e[j-1] = r
                    a, b, t = d[j], e[j], d[j+1]
                    x, y = c*a + s*b, c*b + s*t
                    z, u = c*b - s*a, c*t - s*b
                    d[j], d[j+1] = c*x + s*y, c*u - s*z
                    e[j] = c*z + s*u
                    left, right = q[j], q[j+1]
                    for i in range(min(n, j + step + 2)):
                        x, y = left[i], right[i]
                        left[i], right[i] = c*x + s*y, c*y - s*x
                    if j < hi - 1:
                        f, g = e[j], s*e[j+1]
                        e[j+1] *= c
                if e[hi-1] < 0:
                    e[hi-1] = -e[hi-1]
                    q[hi] = [-x for x in q[hi]]
            lo = hi + 1
    for i in range(n-1):
        if e[i] <= eps * (abs(d[i]) + abs(d[i+1])):
            e[i] = 0.
    H[:] = np.diag(d) + np.diag(e, 1) + np.diag(e, -1)
    return np.array(q, dtype=H.dtype).T


def _real_shifts(H, shifts, eps):
    """DNAPPS (arnaud_n_double.c). Chase one bulge per shift or conjugate pair.

    Never form (H - s)(H - conj(s)). At an exact shift it is singular,
    and the Q of its QR factorization leaves H far from Hessenberg.
    Each unreduced block is chased separately.
    """
    n = len(H)
    h = H.tolist()
    q = np.eye(n).tolist()  # accumulate Q by columns
    small = np.finfo(H.dtype).tiny * (n / eps)
    shifts = shifts.tolist()
    for shift in shifts:
        re, im = shift.real, shift.imag
        pair = im != 0
        # A pair is applied once. More steps than shifts would break the
        # Arnoldi relation, so half a pair is not applied at all.
        if im < 0 or pair and shift.conjugate() not in shifts:
            continue
        lo = 0
        while lo < n:
            hi = lo
            while hi < n-1:
                scale = abs(h[hi][hi]) + abs(h[hi+1][hi+1])
                if not scale:
                    scale = max(sum(abs(row[j]) for row in h) for j in range(n))
                if abs(h[hi+1][hi]) <= max(eps * scale, small):
                    h[hi+1][hi] = 0.
                    break
                hi += 1
            # A conjugate pair leaves a block of order two unchanged.
            if hi - lo > (1 if pair else 0):
                a, c = h[lo][lo], h[lo+1][lo]
                if pair:
                    x = (a*(a-2*re) + math.hypot(re, im)**2) / c + h[lo][lo+1]
                    y = a + h[lo+1][lo+1] - 2*re
                    z = h[lo+2][lo+1]
                else:
                    x, y, z = a - re, c, 0.
                for j in range(lo, hi):
                    three = pair and j + 1 < hi
                    if j > lo:
                        x, y = h[j][j-1], h[j+1][j-1]
                        z = h[j+2][j-1] if three else 0.
                    norm = math.hypot(y, z)
                    if not norm:
                        continue
                    beta = -math.copysign(math.hypot(x, norm), x)
                    tau = (beta-x) / beta
                    y, z = y / (x-beta), z / (x-beta)
                    if j > lo:
                        h[j][j-1], h[j+1][j-1] = beta, 0.
                        if three:
                            h[j+2][j-1] = 0.
                    r0, r1 = h[j], h[j+1]
                    r2 = h[j+2] if three else None
                    for i in range(j, n):
                        dot = r0[i] + y*r1[i]
                        if three:
                            dot += z*r2[i]
                            r2[i] -= dot*tau*z
                        r0[i] -= dot*tau
                        r1[i] -= dot*tau*y
                    for row in h[:min(hi, j+3)+1]:
                        dot = row[j] + y*row[j+1]
                        if three:
                            dot += z*row[j+2]
                            row[j+2] -= dot*tau*z
                        row[j] -= dot*tau
                        row[j+1] -= dot*tau*y
                    q0, q1 = q[j], q[j+1]
                    q2 = q[j+2] if three else None
                    for i in range(n):
                        dot = q0[i] + y*q1[i]
                        if three:
                            dot += z*q2[i]
                            q2[i] -= dot*tau*z
                        q0[i] -= dot*tau
                        q1[i] -= dot*tau*y
            lo = hi + 1
    H[:] = np.array(h)
    return np.array(q, dtype=H.dtype).T


def _arnoldi_shifts(H, shifts, eps):
    """DNAPPS / ZNAPPS. Shifted QR on the projected Hessenberg matrix.

    Conjugate shifts are applied together in real arithmetic. Restore
    positive subdiagonals before extending V.
    """
    n = len(H)
    if not np.iscomplexobj(H):
        q = _real_shifts(H, shifts, eps)
    else:
        q = ident = np.eye(n, dtype=H.dtype)
        for shift in shifts.tolist():
            # Complex Givens rotations acting on adjacent columns.
            rot = ident.copy()
            r = H - shift * ident
            for j in range(n-1):
                x, y = r[j, j], r[j+1, j]
                norm = math.hypot(abs(x), abs(y))
                if norm:
                    x, y = x/norm, y/norm
                    a, b = r[j].copy(), r[j+1].copy()
                    r[j] = x.conjugate()*a + y.conjugate()*b
                    r[j+1] = x*b - y*a
                    a, b = rot[:, j].copy(), rot[:, j+1].copy()
                    rot[:, j] = x*a + y*b
                    rot[:, j+1] = x.conjugate()*b - y.conjugate()*a
            q = q @ rot
            H[:] = np.triu(rot.conj().T @ H @ rot, -1)
    for i in range(1, n):
        t = H[i, i-1]
        if abs(t) <= eps * (abs(H[i-1, i-1]) + abs(H[i, i])):
            H[i, i-1] = 0
        else:
            phase = t / abs(t)
            H[i, :] *= phase.conjugate()
            H[:, i] *= phase
            q[:, i] *= phase
    return q


def _sort(order, key):
    """ARPACK's Shell sort, including its permutation of equal keys."""
    keys = key.tolist()
    gap = len(order) // 2
    while gap:
        for i in range(gap, len(order)):
            while i >= gap and keys[order[i-gap]] > keys[order[i]]:
                order[i-gap], order[i] = order[i], order[i-gap]
                i -= gap
        gap //= 2


def _scores(z, which, real):
    if which[1] == "M":
        key = abs(z)
    elif which[1] == "I":
        key = abs(z.imag) if real else z.imag
    else:
        key = z.real
    return key if which[0] == "L" else -key


def _select(z, bounds, k, which, real, symmetric, order=None):
    """Place unwanted shifts first, ordered by decreasing Ritz bound."""
    if order is None:
        order = list(range(len(z)))
    cut = len(z) - k
    if which == "BE":
        _sort(order, z)
        a, b = min(k//2, cut), max(k//2, cut)
        order[:a], order[b:b+a] = order[b:b+a], order[:a]
    else:
        if real and not symmetric:
            other = which[0] + ("R" if which[1] == "M" else "M")
            _sort(order, _scores(z, other, True))
        _sort(order, _scores(z, which, real))
        if real and not symmetric and cut and z[order[cut-1]] == np.conj(z[order[cut]]):
            cut -= 1
    shifts = order[:cut]
    _sort(shifts, -bounds)
    return shifts, order[cut:]


def _values_only(shifts, wanted, z, bounds, which, eps):
    """DNAUP2 exit sort. All passes matter when the key has ties.

    DNEUPD without vectors copies this order directly. Begin in the
    Hessenberg solver's order, keep conjugates adjacent, move wanted
    values to the front and then sort the converged prefix.
    """
    order = shifts + wanted
    other = which[0] + ("R" if which[1] == "M" else "M")
    secondary = _scores(z, other, True)
    primary = _scores(z, which, True)
    _sort(order, -secondary)
    _sort(order, -primary)
    order = order[:len(wanted)]
    _sort(order, bounds / np.maximum(abs(z), eps ** (2. / 3)))
    _sort(order, primary)
    return order


def _start(rng, n, dtype):
    if dtype.kind == "c":
        x = rng.uniform(-1., 1., (n, 2))
        return (x[:, 0] + 1j * x[:, 1]).astype(dtype)
    return rng.uniform(-1., 1., n).astype(dtype)


def _start_vector(rng, n, dtype):
    # The Python wrapper initializes resid, then IDO=4 requests
    # another draw for GETV0. The first application uses this draw.
    generator = np.random.default_rng(rng)
    generator.uniform(-1., 1., n)
    return _start(generator, n, dtype)


def iterate(op, n, dtype, k, which, ncv, limit, tol, v0, symmetric, rng, vectors, eps, metric=None):
    """SAUP2 / NAUP2. Return the basis, converged Ritz pairs, the residual,
    the iterations and whether all wanted pairs converged.

    eps is the rounding unit of the problem's own dtype, for convergence.
    A single precision problem may be iterated in double precision. Then a pair
    that has converged to eps can hide a wanted one that is not in sight yet
    (in single precision, noise brings that one in). So it goes on to the
    accuracy of double precision, for about as many restarts again at most
    (a single precision LinearOperator may never get there), and returns the
    last pairs that had converged to eps.
    """
    real = dtype.kind != "c"
    Q = np.empty((n, ncv), dtype=dtype)
    H = np.zeros((ncv, ncv), dtype=dtype)
    small = np.finfo(H.real.dtype).eps
    threshold = tol if tol > 0 else eps
    further = tol if tol > 0 else small
    found, last = None, limit + 1
    generator = np.random.default_rng(rng)
    if v0 is None:
        v0 = _start_vector(generator, n, dtype)
    r = op(np.asarray(v0, dtype=dtype).reshape(n))
    norm = np.linalg.norm if metric is None else lambda x: math.sqrt(abs(x @ metric(x)))
    if real and not symmetric:
        norm = lambda x: math.hypot(*x.tolist())
    beta = norm(r)
    if not beta:
        from ._eigen import ArpackError
        raise ArpackError(-9)
    keep = 0
    for it in range(1, limit + 2):
        for j in range(keep, ncv):
            if j:
                H[j, j-1] = beta
            if not beta:
                # GETV0 after a split. Try the range of OP first.
                basis = Q[:, :j]
                for attempt in range(3):
                    r = _start(generator, n, dtype)
                    if not attempt:
                        r = op(r)
                    for _ in range(2):
                        before = norm(r)
                        r -= basis @ (basis.conj().T @ (r if metric is None else metric(r)))
                        beta = norm(r)
                        if beta > math.sqrt(.5) * before:
                            break
                    else:
                        beta = 0.
                    if beta:
                        break
                if not beta:
                    _unsupported("Arnoldi restart in an invariant subspace")
            Q[:, j] = r * (1. / beta)
            basis = Q[:, :j+1]
            r = op(Q[:, j])
            # Classical Gram-Schmidt with up to two refinement passes.
            # Accumulate H during orthogonalization. Recomputing Q* A Q
            # afterwards changes its small entries and the Schur order.
            H[:j+1, j] = 0
            if symmetric and j:
                H[j-1, j] = H[j, j-1]
            beta = norm(r)
            for _ in range(3):
                before = beta
                h = basis.conj().T @ (r if metric is None else metric(r))
                r = r - basis @ h
                if symmetric:
                    H[j, j] += h[j]
                else:
                    H[:j+1, j] += h
                beta = norm(r)
                if beta > math.sqrt(.5) * before:
                    break
            else:
                r[:] = 0
                beta = 0.
        if symmetric:
            z, v = linalg.eigh(H)
        else:
            z, v = linalg.eig(H)
        bounds = beta * abs(v[-1])
        shifts, wanted = _select(z, bounds, k, which, real, symmetric)
        scale = np.maximum(abs(z), eps ** (2. / 3))
        good = bounds <= threshold * scale
        idx = [i for i in wanted if good[i]]
        count = len(idx)
        if count == len(wanted) or it > limit and found is None:
            if real and not symmetric and count > 1:
                if vectors or count < len(wanted):
                    if small == eps:
                        idx = _extract_order(H, z, idx, small)
                    else:
                        idx = [i for i in _schur_order(H, z, small) if i in idx]
                else:
                    order = _schur_order(H, z, small)
                    idx = _values_only(*_select(z, bounds, k, which, real, symmetric, order), z, bounds, which, eps)
            else:
                idx.sort()
            found = Q, z[idx], v[:, idx], r, it, count == len(wanted)
            if it >= last or (bounds <= further * scale)[wanted].all():
                return found
            last = min(last, 2 * it + 10)
            found = Q.copy(), *found[1:]
        if it >= last:
            return found

        # Locked blocks cannot provide shifts. Retain additional Ritz
        # vectors as convergence proceeds to prevent stagnation.
        keep = len(wanted) + sum(bounds[i] == 0 for i in shifts)
        keep += min(count, (ncv-keep)//2)
        if keep == 1 and ncv > 3:
            keep = max(2, ncv//2)
        if real and not symmetric:
            keep = min(keep, ncv-2)
        if keep > len(wanted):
            shifts, wanted = _select(z, bounds, keep, which, real, symmetric)
        keep = len(wanted)
        if not shifts:
            _unsupported("Arnoldi restart without usable shifts")
        apply = _lanczos_shifts if symmetric else _arnoldi_shifts
        rot = apply(H, z[shifts], small)
        basis = Q @ rot[:, :keep+1]
        Q[:, :keep] = basis[:, :keep]
        r = rot[-1, keep-1] * r + H[keep, keep-1] * basis[:, keep]
        beta = norm(r)
