"""Krylov iterations over NumPy vectors. op.times and op.ctimes apply
the operator and its adjoint. M.solve and M.csolve apply the inverse
preconditioner and its adjoint. Only callers supplying a history budget
keep residual histories. Callbacks see copies of completed iterates.
"""

import math as _math

import numpy as np

_EPS = 2.220446049250313e-16
# (stagnation: this many steps in a row that change x by less than eps relative to it)
_STAG_STEPS = 3


def _norm(v):
    if not v.size:
        return 0.0
    norm = float(np.linalg.norm(v))
    if 2.0**-511 <= norm < _math.inf:
        return norm
    # Scale when the sum of squares could have underflowed or overflowed.
    mag = np.abs(v)
    scale = float(np.max(mag))
    if scale == 0.0 or not _math.isfinite(scale):
        return scale
    return scale * _math.sqrt(float(np.sum((mag / scale) ** 2)))


def _dot(a, b):
    """a'*b, conjugating a"""
    return np.vdot(a, b) if np.iscomplexobj(a) else np.dot(a, b)


def _finite(z):
    return bool(np.all(np.isfinite(z)))


class _History(list):
    """a residual history whose every entry is admitted (_Budget.take) before it is appended"""

    def __init__(self, budget, first=()):
        list.__init__(self)
        self.budget = budget
        for v in first:
            self.append(v)

    def append(self, v):
        if self.budget is not None:
            self.budget.take()
            list.append(self, v)

    def __setitem__(self, index, value):
        if self.budget is not None:
            list.__setitem__(self, index, value)


def _cg_steps(op, b, target, maxit, M, x, callback, bicg, eps):
    """SciPy tests the residual on entry to a step. Only BiCGSTAB
    has an additional exit halfway through a step, before the callback.
    MATLAB's stagnation, best-iterate and history rules stay separate.
    """
    dot = np.vdot if np.iscomplexobj(b) else np.dot
    r = b - op.times(x) if x.any() else b.copy()
    shadow = r.copy() if bicg else None
    for it in range(maxit):
        if np.linalg.norm(r) < target:
            return x, 0
        if bicg:
            rho = dot(shadow, r)
            if abs(rho) < eps * eps:
                return x, -10
            if it:
                if abs(omega) < eps * eps:
                    return x, -11
                p = r + ((rho / previous) * (alpha / omega)) * (p - omega * v)
            else:
                p = r.copy()
            z = M.solve(p)
            v = op.times(z)
            denom = dot(shadow, v)
            if denom == 0:
                return x, -11
            alpha = rho / denom
            s = r - alpha * v
            x = x + alpha * z
            if np.linalg.norm(s) < target:
                return x, 0
            z = M.solve(s)
            t = op.times(z)
            omega = np.divide(dot(t, s), dot(t, t))
            x = x + omega * z
            r = s - omega * t
        else:
            z = M.solve(r)
            rho = dot(r, z)
            p = z if not it else z + np.divide(rho, previous) * p
            q = op.times(p)
            alpha = np.divide(rho, dot(p, q))
            x = x + alpha * p
            r = r - alpha * q
        previous = rho
        if callback is not None:
            callback(x.copy())
    return x, maxit


def _pcg(op, b, tol, maxit, M, x0, budget, callback=None, atol=0.0):
    """preconditioned conjugate gradients: (x, flag, relres, iter, resvec, last iteration tried)"""
    n2b = _norm(b)
    if n2b == 0:
        return np.zeros_like(x0), 0, 0.0, 0, [0.0], 0
    x = x0.copy()
    r = b - op.times(x)
    normr = _norm(r)
    resvec = _History(budget, [normr])
    tolb = max(tol * n2b, atol)
    if normr <= tolb:
        return x, 0, normr / n2b, 0, resvec, 0
    xmin, normrmin, imin = x.copy(), normr, 0
    flag, rho, p, stag, ii = 1, 1.0, None, 0, 0
    for ii in range(1, maxit + 1):
        z = M.solve(r)
        if z is None:
            flag = 2
            break
        rho1, rho = rho, _dot(r, z)
        if rho == 0 or not _finite(rho):
            flag = 4
            break
        if ii == 1:
            p = z
        else:
            beta = rho / rho1
            if beta == 0 or not _finite(beta):
                flag = 4
                break
            p = z + beta * p
        q = op.times(p)
        pq = _dot(p, q)
        if not _finite(pq) or np.real(pq) <= 0:
            flag = 4
            break
        alpha = rho / pq
        if not _finite(alpha):
            flag = 4
            break
        stag = stag + 1 if _norm(p) * abs(alpha) < _EPS * _norm(x) else 0
        x = x + alpha * p
        if callback is not None:
            callback(x.copy())
        r = r - alpha * q
        normr = _norm(r)
        resvec.append(normr)
        if normr <= tolb or stag >= _STAG_STEPS:
            # (the recurrence says the tolerance is met: b - A*x says whether it is, and goes on from there)
            r = b - op.times(x)
            normr = _norm(r)
            resvec[ii] = normr
            if normr <= tolb:
                return x, 0, normr / n2b, ii, resvec, ii
        if normr < normrmin:
            xmin, normrmin, imin = x.copy(), normr, ii
        if stag >= _STAG_STEPS:
            flag = 3
            break
    if budget is None:
        xmin = x
    return xmin, flag, _norm(b - op.times(xmin)) / n2b, imin, resvec, ii


def _minres(op, b, tol, maxit, M, x0, budget, callback=None, atol=0.0):
    """MINRES (Paige and Saunders): the Lanczos process on A, preconditioned by a symmetric positive definite M, and
    the residual's norm kept by plane rotations.  That norm is the recurrence's estimate (in M's inverse, scaled by
    the first ratio); where it passes tol, the true residual is computed.  Where that doesn't pass too, the estimate
    no longer speaks for the true residual (a badly scaled M can hide a component of the residual from it): the
    Lanczos process restarts from the true residual, every step still counted against maxit, and from then on the
    iterates are compared by their true residuals"""
    n2b = _norm(b)
    if n2b == 0:
        return np.zeros_like(x0), 0, 0.0, 0, [0.0], 0
    x = x0.copy()
    r1 = b - op.times(x)
    normr = _norm(r1)
    resvec = _History(budget, [normr])
    tolb = max(tol * n2b, atol)
    if normr <= tolb:
        return x, 0, normr / n2b, 0, resvec, 0
    xmin, normrmin, imin = x.copy(), normr, 0
    flag, stag, ii = 1, 0, 0
    restarted = False
    # (the iterate of least true residual found so far)
    xbest, nbest, ibest = x.copy(), normr, 0
    while True:
        # (a Lanczos process from r1, x's true residual)
        y = M.solve(r1)
        if y is None:
            if ii == 0:
                return x, 2, normr / n2b, 0, resvec, 0
            flag = 2
            break
        b2 = np.real(_dot(r1, y))
        if budget is None and b2 == 0:
            return x, 0, normr / n2b, ii, resvec, ii
        if b2 <= 0 or (budget is not None and not _finite(b2)):
            if ii == 0:
                return x, 5, normr / n2b, 0, resvec, 0
            flag = 5
            break
        beta1 = _math.sqrt(b2)
        oldb, beta, dbar, epsln, phibar = 0.0, beta1, 0.0, 0.0, beta1
        cs, sn = -1.0, 0.0
        w = w2 = np.zeros_like(x)
        r2 = r1
        # (phibar is the residual's norm in M's inverse: the true residual's is scaled by the first one's ratio)
        scale = normr / beta1
        k = 0
        restart = False
        while ii < maxit:
            ii += 1
            k += 1
            v = y / beta
            y = op.times(v)
            if k >= 2:
                y = y - (beta / oldb) * r1
            alfa = np.real(_dot(v, y))
            y = y - (alfa / beta) * r2
            r1, r2 = r2, y
            y = M.solve(r2)
            if y is None:
                flag = 2
                break
            oldb = beta
            b2 = np.real(_dot(r2, y))
            if b2 < 0 or (budget is not None and not _finite(b2)):
                flag = 5
                break
            beta = _math.sqrt(b2)
            oldeps = epsln
            delta = cs * dbar + sn * alfa
            gbar = sn * dbar - cs * alfa
            epsln = sn * beta
            dbar = -cs * beta
            gamma = _math.hypot(gbar, beta)
            if budget is None and gamma == 0:
                return x, 0, normr / n2b, ii, resvec, ii
            if gamma == 0 or (budget is not None and not _math.isfinite(gamma)):
                flag = 4
                break
            cs, sn = gbar / gamma, beta / gamma
            phi = cs * phibar
            phibar = sn * phibar
            w1, w2 = w2, w
            w = (v - oldeps * w1 - delta * w2) / gamma
            step = phi * w
            # (stagnation: steps below x's precision; after a restart, MATLAB's own test, x unchanged by the step)
            xn = x + step
            if restarted:
                stag = stag + 1 if np.array_equal(xn, x) else 0
            else:
                stag = stag + 1 if _norm(step) < _EPS * _norm(x) else 0
            stagnated = stag >= (2 if restarted else _STAG_STEPS)
            x = xn
            if callback is not None:
                callback(x.copy())
            normr = abs(phibar) * scale
            resvec.append(normr)
            if normr <= tolb or beta == 0 or stagnated:
                estimated = normr <= tolb
                r = b - op.times(x)
                normr = _norm(r)
                resvec[ii] = normr
                if normr <= tolb:
                    return x, 0, normr / n2b, ii, resvec, ii
                if normr < nbest:
                    xbest, nbest, ibest = x.copy(), normr, ii
                # (the estimate passed tol and the true residual didn't: restart from it)
                restart = estimated and beta != 0
            if normr < normrmin:
                xmin, normrmin, imin = x.copy(), normr, ii
            if restart:
                break
            if stagnated:
                flag = 3
                break
            if beta == 0:
                # (the Lanczos process ended: x is the best the Krylov space holds, and it didn't meet the tolerance)
                flag = 4
                break
        if not restart:
            break
        restarted = True
        r1 = r
        stag = 0
        if ii >= maxit:
            break
    if restarted:
        # (after a restart the estimate can't choose the iterate: the least true residual among those computed, xmin's
        # and the last iterate's)
        cands = [(nbest, ibest, xbest), (_norm(b - op.times(xmin)), imin, xmin)]
        if imin != ii:
            cands.append((_norm(b - op.times(x)), ii, x))
        normrmin, imin, xmin = min(cands, key=lambda c: (c[0], c[1]))
    if budget is None:
        xmin = x
    return xmin, flag, _norm(b - op.times(xmin)) / n2b, imin, resvec, ii


def _gmres(op, b, tol, restart, outer, M, x0, n, budget, matmul, callback=None,
           callback_type=None, target=None, inner_limit=None):
    """restarted GMRES (Saad and Schultz) on M\\A x = M\\b: Arnoldi with modified Gram-Schmidt, orthogonalized
    twice, and Givens rotations for the least-squares problem; (x, flag, relres, [outer inner], resvec, stop)"""
    # (b with an Inf: M\\b and M\\r0 keep it, so the residual Inf meets tol*Inf, relative residual NaN, as MATLAB)
    keep = not _finite(b)
    mb = M.solve(b, keep=keep)
    if mb is None:
        return x0, 2, 1.0, [0, 0], [_norm(b)], [0, 0]
    n2b = _norm(mb)
    if n2b == 0 and target is not None:
        if _norm(b - op.times(x0)) <= target:
            return x0, 0, 0.0, [0, 0], [], [0, 0]
        # Singular left preconditioner. Normalizing a zero Arnoldi
        # vector propagates NaNs through the remaining iterations.
        n2b = _math.nan
    if n2b == 0:
        return np.zeros_like(x0), 0, 0.0, [0, 0], [0.0], [0, 0]
    tolb = tol * n2b
    x = x0.copy()
    residual = b - op.times(x)
    r = M.solve(residual, keep=keep)
    if r is None:
        return x, 2, 1.0, [0, 0], [_norm(b)], [0, 0]
    normr = _norm(r)
    resvec = _History(budget, [normr])
    if (normr <= tolb if target is None else _norm(residual) <= target):
        return x, 0, normr / n2b, [0, 0], resvec, [0, 0]
    xmin, normrmin, itmin = x.copy(), normr, [0, 0]
    dt = np.complex128 if np.iscomplexobj(r) or np.iscomplexobj(x) else np.float64
    flag, stop = 1, [0, 0]
    count = 0
    for o in range(1, outer + 1):
        beta = _norm(r)
        if beta == 0 and target is None:
            flag = 4
            break
        V = np.zeros((restart + 1, n), dtype=dt)
        H = np.zeros((restart + 1, restart), dtype=dt)
        cs = np.zeros(restart, dtype=dt)
        sn = np.zeros(restart, dtype=dt)
        g = np.zeros(restart + 1, dtype=dt)
        V[0] = r / beta
        g[0] = beta
        k = 0
        done = False
        for k in range(1, restart + 1):
            stop = [o, k]
            w = M.solve(op.times(V[k - 1]))
            if w is None:
                flag, done = 2, True
                k -= 1
                break
            for _pass in range(2):
                for j in range(k):
                    h = _dot(V[j], w)
                    H[j, k - 1] += h
                    w = w - h * V[j]
            hk = _norm(w)
            # (a Krylov space of the whole dimension: the next vector is zero, exactly)
            if k >= n:
                hk = 0.0
            H[k, k - 1] = hk
            if hk != 0:
                V[k] = w / hk
            for j in range(k - 1):
                t = cs[j] * H[j, k - 1] + sn[j] * H[j + 1, k - 1]
                H[j + 1, k - 1] = -np.conj(sn[j]) * H[j, k - 1] + cs[j] * H[j + 1, k - 1]
                H[j, k - 1] = t
            a, c = H[k - 1, k - 1], H[k, k - 1]
            den = _math.hypot(abs(a), abs(c))
            if den == 0:
                flag, done = 4, True
                k -= 1
                break
            cs[k - 1] = abs(a) / den
            sn[k - 1] = (a / abs(a) if a != 0 else 1.0) * np.conj(c) / den
            H[k - 1, k - 1] = cs[k - 1] * a + sn[k - 1] * c
            H[k, k - 1] = 0
            g[k] = -np.conj(sn[k - 1]) * g[k - 1]
            g[k - 1] = cs[k - 1] * g[k - 1]
            est = abs(g[k])
            resvec.append(est)
            count += 1
            if callback is not None and callback_type != "x":
                callback(est / _norm(b))
            if inner_limit is not None and count >= inner_limit:
                done = True
            if done or est <= tolb or hk == 0:
                break
        if k > 0:
            y = np.zeros(k, dtype=dt)
            for i in range(k - 1, -1, -1):
                y[i] = (g[i] - np.dot(H[i, i + 1:k], y[i + 1:k])) / H[i, i]
            if target is None and not _finite(y):
                flag = 4
                break
            step = matmul(y, V[:k])
            stagnant = _norm(step) < _EPS * _norm(x)
            x = x + step
        else:
            stagnant = False
        if callback is not None and callback_type == "x":
            callback(x.copy())
        residual = b - op.times(x)
        r = M.solve(residual)
        if r is None:
            flag = 2
            break
        normr = _norm(r)
        if (normr <= tolb if target is None else _norm(residual) <= target):
            return x, 0, normr / n2b, [o, k], resvec, [o, k]
        if target is not None:
            # An early stop on the preconditioned estimate can hide a
            # large true residual. Tighten the next cycle's inner test.
            if normr <= tolb:
                tolb = min(tolb, normr * 0.25)
        if normr < normrmin:
            xmin, normrmin, itmin = x.copy(), normr, [o, k]
        if done:
            break
        if stagnant:
            flag = 3
            break
    if budget is None:
        xmin = x
    r = M.solve(b - op.times(xmin))
    relres = _norm(r) / n2b if r is not None else normrmin / n2b
    return xmin, flag, relres, itmin, resvec, stop


def _bicgstab(op, b, tol, maxit, M, x0, budget, callback=None, atol=0.0):
    """BiCGSTAB (van der Vorst), right preconditioned: two half iterations a step, each with its residual"""
    n2b = _norm(b)
    if n2b == 0:
        return np.zeros_like(x0), 0, 0.0, 0, [0.0], 0
    x = x0.copy()
    r = b - op.times(x)
    normr = _norm(r)
    resvec = _History(budget, [normr])
    tolb = max(tol * n2b, atol)
    if normr <= tolb:
        return x, 0, normr / n2b, 0, resvec, 0
    rt = r.copy()
    xmin, normrmin, imin = x.copy(), normr, 0
    flag, rho, alpha, omega, stag = 1, 1.0, 1.0, 1.0, 0
    p = v = None
    stop = 0
    for ii in range(1, maxit + 1):
        stop = ii
        rho1, rho = rho, _dot(rt, r)
        if rho == 0 or not _finite(rho):
            flag = 4
            break
        if ii == 1:
            p = r
        else:
            beta = (rho / rho1) * (alpha / omega)
            if beta == 0 or not _finite(beta):
                flag = 4
                break
            p = r + beta * (p - omega * v)
        ph = M.solve(p)
        if ph is None:
            flag = 2
            break
        v = op.times(ph)
        rtv = _dot(rt, v)
        if rtv == 0 or not _finite(rtv):
            flag = 4
            break
        alpha = rho / rtv
        if not _finite(alpha):
            flag = 4
            break
        stag = stag + 1 if _norm(ph) * abs(alpha) < _EPS * _norm(x) else 0
        xhalf = x + alpha * ph
        s = r - alpha * v
        normr = _norm(s)
        resvec.append(normr)
        if normr <= tolb or stag >= _STAG_STEPS:
            normr = _norm(b - op.times(xhalf))
            resvec[-1] = normr
            if normr <= tolb:
                return xhalf, 0, normr / n2b, ii - 0.5, resvec, ii - 0.5
        if normr < normrmin:
            xmin, normrmin, imin = xhalf.copy(), normr, ii - 0.5
        if stag >= _STAG_STEPS:
            flag, stop = 3, ii - 0.5
            break
        sh = M.solve(s)
        if sh is None:
            flag, stop = 2, ii - 0.5
            break
        t = op.times(sh)
        tt = np.real(_dot(t, t))
        if tt == 0 or not _finite(tt):
            flag = 4
            break
        omega = _dot(t, s) / tt
        if omega == 0 or not _finite(omega):
            flag = 4
            break
        stag = stag + 1 if _norm(sh) * abs(omega) < _EPS * _norm(xhalf) else 0
        x = xhalf + omega * sh
        if callback is not None:
            callback(x.copy())
        r = s - omega * t
        normr = _norm(r)
        resvec.append(normr)
        if normr <= tolb or stag >= _STAG_STEPS:
            r = b - op.times(x)
            normr = _norm(r)
            resvec[-1] = normr
            if normr <= tolb:
                return x, 0, normr / n2b, ii, resvec, ii
        if normr < normrmin:
            xmin, normrmin, imin = x.copy(), normr, ii
        if stag >= _STAG_STEPS:
            flag = 3
            break
    if budget is None:
        xmin = x
    return xmin, flag, _norm(b - op.times(xmin)) / n2b, imin, resvec, stop


def _bidiag(op, M, u, v, alpha):
    """One Golub-Kahan step. A failed preconditioner returns None."""
    z = M.solve(v)
    if z is None:
        return None
    u = op.times(z) - alpha * u
    beta = _norm(u)
    if beta != 0:
        u = u / beta
    vv = M.csolve(op.ctimes(u))
    if vv is None:
        return None
    v = vv - beta * v
    alpha = _norm(v)
    if alpha != 0:
        v = v / alpha
    return u, v, alpha, beta


def _lsqr(op, b, tol, maxit, M, x0, budget, stats=None):
    """LSQR (Paige and Saunders): Golub-Kahan bidiagonalization of A*inv(M), right preconditioned; converged when
    norm(b - A*x)/norm(b) or the scaled normal-equations residual meets tol"""
    n2b = _norm(b)
    if stats is None and n2b == 0:
        return np.zeros_like(x0), 0, 0.0, 0, [0.0], [], 0
    x = x0.copy()
    u = b - op.times(x)
    beta = _norm(u)
    resvec, lsvec = _History(budget, [beta]), _History(budget)
    tolb = tol * n2b
    # (b with an Inf: preconditioned, the first direction r/norm(r) is not finite, so flag 2, as MATLAB; without,
    # the residual Inf meets tol*Inf)
    if stats is not None:
        if beta == 0:
            return stats.result(x, 0, 0, 0.0, 0.0)
        tolb = 0.0
    if not _finite(beta) and M.ops:
        return x, 2, _math.nan, 0, resvec, lsvec, 0
    if beta <= tolb:
        return x, 0, beta / n2b, 0, resvec, lsvec, 0
    u = u / beta
    v = M.csolve(op.ctimes(u))
    if v is None:
        return x, 2, beta / n2b, 0, resvec, lsvec, 0
    alpha = _norm(v)
    if alpha != 0:
        v = v / alpha
    if stats is not None:
        if alpha == 0 or maxit <= 0:
            return stats.result(x, 0, 0, 0.0, 0.0)
        ddnorm = 0.0
    w = v.copy()
    phibar, rhobar = beta, alpha
    anorm2 = 0.0
    xmin, normrmin, imin = x.copy(), beta, 0
    flag, stag, ii = 1, 0, 0
    for ii in range(1, maxit + 1):
        if alpha == 0:
            # (A'*r is zero: x already solves the least-squares problem)
            return x, 0, _norm(b - op.times(x)) / n2b, ii - 1, resvec, lsvec, ii - 1
        pair = _bidiag(op, M, u, v, alpha)
        if pair is None:
            flag = 2
            break
        oldalpha = alpha
        u, v, alpha, beta = pair
        anorm2 += oldalpha * oldalpha + beta * beta
        if stats is not None and stats.damp:
            # Eliminate the extra diagonal of the augmented problem.
            anorm2 += stats.damp ** 2
            radius = _math.hypot(rhobar, stats.damp)
            phibar *= rhobar / radius
            rhobar = radius
        rho = _math.hypot(rhobar, beta)
        if rho == 0 or (stats is None and not _math.isfinite(rho)):
            flag = 4
            break
        c, s = rhobar / rho, beta / rho
        theta = s * alpha
        rhobar = -c * alpha
        phi = c * phibar
        phibar = s * phibar
        d = M.solve(w)
        if d is None:
            flag = 2
            break
        step = (phi / rho) * d
        stag = stag + 1 if _norm(step) < _EPS * _norm(x) else 0
        x = x + step
        w = v - (theta / rho) * w
        if stats is not None:
            direction = d / rho
            ddnorm += _norm(direction) ** 2
            if stats.calc_var:
                stats.var += np.abs(direction) ** 2
            anorm = _math.sqrt(anorm2)
            result = stats.result(x, ii, maxit, anorm, anorm * _math.sqrt(ddnorm))
            if result[1] or alpha == 0:
                return result
            continue
        normr = abs(phibar)
        normar = abs(phibar * alpha * c)
        ls = normar / _math.sqrt(anorm2) if anorm2 > 0 else 0.0
        resvec.append(normr)
        lsvec.append(ls)
        # (converged by the relative residual, or by the scaled normal-equations residual relative to the residual,
        # Paige and Saunders's test, which no scaling of b changes; lsvec reports it unscaled by the residual, as
        # MATLAB's page defines lsvec)
        if normr <= tolb or ls <= tol * normr or stag >= _STAG_STEPS:
            true = _norm(b - op.times(x))
            resvec[ii] = true
            if true <= tolb or ls <= tol * normr:
                return x, 0, true / n2b, ii, resvec, lsvec, ii
            normr = true
        if normr < normrmin:
            xmin, normrmin, imin = x.copy(), normr, ii
        if stag >= _STAG_STEPS:
            flag = 3
            break
    if stats is not None:
        return stats.result(x, ii, ii, _math.sqrt(anorm2), _math.inf)
    return xmin, flag, _norm(b - op.times(xmin)) / n2b, imin, resvec, lsvec, ii


class _LeastSquares:
    """Stopping tests for the augmented problem [A; damp I] and diagnostics.

    Recompute the two residuals directly, including the displacement from
    x0 for regularization. This costs two additional products per step but
    avoids subtracting nearly equal squared norms to recover ||b - Ax||.
    """

    def __init__(self, op, b, x0, damp, atol, btol, conlim, method, calc_var=False):
        self.op, self.b, self.x0 = op, b, x0
        self.damp, self.atol, self.btol = damp, atol, btol
        self.bnorm, self.conlim = _norm(b), conlim
        self.method, self.calc_var = method, calc_var
        if method == "lsqr":
            self.var = np.zeros(x0.size)

    def result(self, x, it, limit, anorm, cond):
        r = self.b - self.op.times(x)
        rnorm = _norm(r)
        normal = self.op.ctimes(r)
        aug = rnorm
        if self.damp:
            dx = self.damp * (x - self.x0)
            aug = _math.hypot(rnorm, _norm(dx))
            normal = normal - self.damp * dx
        arnorm = _norm(normal)
        # LSQR's right rotation estimates the correction, LSMR measures
        # the iterate. Neither updates its estimate before the first step.
        xnorm = _norm(x - self.x0 if self.method == "lsqr" else x) if it else 0.0
        stop = 0
        if it:
            scale = anorm * xnorm
            if aug <= self.btol * self.bnorm + self.atol * scale:
                stop = 1
            elif arnorm <= self.atol * anorm * aug:
                stop = 2
            elif self.conlim > 0 and cond >= self.conlim:
                stop = 3
            elif aug <= _EPS * (self.bnorm + scale):
                stop = 4
            elif arnorm <= _EPS * anorm * aug:
                stop = 5
            elif cond * _EPS >= 1:
                stop = 6
            elif it >= limit:
                stop = 7
        if self.method == "lsqr":
            return x, stop, it, rnorm, aug, anorm, cond, arnorm, xnorm, self.var
        return x, stop, it, aug, arnorm, anorm, cond, xnorm


def _lsmr(op, b, maxit, M, x0, stats):
    """LSMR (Fong and Saunders, 2011, Algorithm 2).

    First triangularize the damped bidiagonal, then its transpose.
    Only the last two search directions of the second QR are needed.
    """
    x = x0.copy()
    u = b - op.times(x)
    beta = _norm(u)
    if beta:
        u = u / beta
    v = op.ctimes(u)
    alpha = _norm(v)
    if beta == 0 or alpha == 0 or maxit <= 0 or stats.bnorm == 0:
        if stats.bnorm == 0 and alpha * beta != 0:
            return np.zeros_like(x), 0, 0, beta, alpha * beta, alpha, 1.0, 0.0
        return stats.result(x, 0, 0, alpha, 1.0)
    v = v / alpha
    alphabar, zetabar = alpha, alpha * beta
    rho = rhobar = cbar = 1.0
    sbar = 0.0
    h, hbar = v, np.zeros_like(v)
    largest, smallest = 0.0, _math.inf
    anorm = 0.0
    for it in range(1, maxit + 1):
        prev = alpha
        u, v, alpha, beta = _bidiag(op, M, u, v, alpha)
        anorm = _math.hypot(_math.hypot(anorm, prev), beta)
        oldrho, oldbar = rho, rhobar
        pivot = _math.hypot(alphabar, stats.damp)
        rho = _math.hypot(pivot, beta)
        if not rho:
            raise ArithmeticError("lsmr: bidiagonalization broke down")
        theta = (beta / rho) * alpha
        alphabar = (pivot / rho) * alpha
        diagonal, offdiag = cbar * rho, sbar * rho
        rhobar = _math.hypot(diagonal, theta)
        if not rhobar:
            raise ArithmeticError("lsmr: triangularization broke down")
        cbar, sbar = diagonal / rhobar, theta / rhobar
        zeta, zetabar = cbar * zetabar, -sbar * zetabar
        hbar = h - (offdiag / oldbar) * (rho / oldrho) * hbar
        x = x + (zeta / rho / rhobar) * hbar
        h = v - (theta / rho) * h
        if it > 1:
            largest = max(largest, oldbar)
            smallest = min(smallest, oldbar)
        low = min(smallest, diagonal)
        cond = max(largest, diagonal) / low if low else _math.inf
        result = stats.result(x, it, maxit, anorm, cond)
        if result[1]:
            return result
