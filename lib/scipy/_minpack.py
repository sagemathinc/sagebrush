"""Dense real MINPACK for scipy.optimize.root and least_squares.

SciPy 1.18.1 (BSD 3-Clause), _root.py and _minpack_py.py, and MINPACK
(hybrd/hybrj, lmdif/lmder, see NOTICE.md). Store the factors by columns,
as returned to Python in fjac. The scalar sums in the QR and update loops
must accumulate from left to right, without a compensated sum or BLAS.
"""
from math import sqrt, fsum, isfinite
from warnings import warn
import numpy as np
from scipy.optimize import (MemoizeJac, OptimizeResult, _admit, _unsupported,
                            _check_unknown_options, _lb_two_prod, _lb_div as divide)

EPS = 2.220446049250313e-16
TINY = 2.2250738585072014e-308


class error(Exception):
    """Invalid array supplied to the MINPACK callback."""


def square(x):
    return x * x


def enorm(x):
    # MINPACK partitions the sum into large, intermediate and small terms.
    large = middle = small = hi = lo = 0.0
    cutoff = 1.3043817825332783e19 / len(x)
    for a in x:
        b = abs(a)
        if b > 3.833233541708435e-20:
            if b < cutoff:
                middle += a * a
            elif b > hi:
                large = 1.0 + large * square(hi / a)
                hi = b
            else:
                large += square(a / hi)
        elif b > lo:
            small = 1.0 + small * square(lo / a)
            lo = b
        elif b != 0:
            small += square(divide(a, lo))
    if large:
        return hi * sqrt(large + (middle / hi) / hi)
    if middle:
        if middle >= lo:
            return sqrt(middle * (1.0 + (lo / middle) * (lo * small)))
        return sqrt(lo * ((middle / lo) + lo * small))
    return lo * sqrt(small)


def scaled(diag, x):
    return [d * a for d, a in zip(diag, x)]


def dot(x, y, start, stop):
    s = 0.0
    for i in range(start, stop):
        s += x[i] * y[i]
    return s


def reflect(v, y, j):
    if v[j]:
        t = dot(v, y, j, len(v)) / v[j]
        for i in range(j, len(v)):
            y[i] -= t * v[i]


def qrfac(a, f, pivot):
    m, n = len(f), len(a)
    perm = list(range(n))
    norms = [enorm(col) for col in a]
    rdiag = norms.copy()
    work = norms.copy()
    qtf = f.copy()
    for j in range(n):
        if pivot:
            k = j
            for i in range(j + 1, n):
                if rdiag[i] > rdiag[k]:
                    k = i
            a[j], a[k] = a[k], a[j]
            perm[j], perm[k] = perm[k], perm[j]
            rdiag[k], work[k] = rdiag[j], work[j]
        v = a[j]
        norm = enorm(v[j:])
        if norm:
            if v[j] < 0:
                norm = -norm
            for i in range(j, m):
                v[i] /= norm
            v[j] += 1.0
            for k in range(j + 1, n):
                reflect(v, a[k], j)
                if pivot and rdiag[k]:
                    t = a[k][j] / rdiag[k]
                    rdiag[k] *= sqrt(max(0.0, 1.0 - t * t))
                    if 0.05 * square(rdiag[k] / work[k]) <= EPS:
                        rdiag[k] = work[k] = enorm(a[k][j+1:])
            reflect(v, qtf, j)
        rdiag[j] = -norm
    return norms, rdiag, perm, qtf[:n]


def qform(a):
    n = len(a)
    q = [[0.0] * n for i in range(n)]
    for j in reversed(range(n)):
        q[j][j] = 1.0
        for k in range(j, n):
            reflect(a[j], q[k], j)
    return q


def dogleg(r, diag, qtb, delta):
    # r here is by rows. Back-substitute for the Gauss-Newton direction.
    n = len(diag)
    x = [0.0] * n
    for j in reversed(range(n)):
        t = r[j][j]
        if not t:
            for i in range(j + 1):
                t = max(t, abs(r[i][j]))
            t = EPS * t or EPS
        x[j] = (qtb[j] - dot(r[j], x, j + 1, n)) / t
    qnorm = enorm(scaled(diag, x))
    if qnorm <= delta:
        return x
    g = [0.0] * n
    for j in range(n):
        for i in range(j, n):
            g[i] += r[j][i] * qtb[j]
        g[j] /= diag[j]
    gnorm = enorm(g)
    sgnorm = 0.0
    alpha = divide(delta, qnorm)
    if gnorm:
        g = [(v / gnorm) / d for v, d in zip(g, diag)]
        t = enorm([dot(r[j], g, j, n) for j in range(n)])
        sgnorm = divide(divide(gnorm, t), t)
        alpha = 0.0
        if sgnorm < delta:
            u, v = sgnorm / delta, delta / qnorm
            bnorm = enorm(qtb)
            t = (bnorm / gnorm) * (bnorm / qnorm) * u
            t = t - v * square(u) + sqrt(square(t - v) + (1.0 - square(v)) * (1.0 - square(u)))
            alpha = v * (1.0 - square(u)) / t
    t = (1.0 - alpha) * min(sgnorm, delta)
    return [t * a + alpha * b for a, b in zip(g, x)]


def rotation(a, b):
    if abs(a) < abs(b):
        cot = a / b
        s = 0.5 / sqrt(0.25 + 0.25 * cot * cot)
        return s * cot, s
    t = b / a
    c = 0.5 / sqrt(0.25 + 0.25 * t * t)
    return c, c * t


def rank_one(r, q, qtf, u, v):
    # r1updt eliminates the spike in two passes. r1mpyq recovers each
    # rotation from a single stored number (including its roundoff).
    n = len(r)
    w = [0.0] * (n - 1) + [r[-1][-1]]
    for first in (True, False):
        if not first:
            for i in range(n):
                w[i] += v[-1] * u[i]
        for j in (reversed(range(n - 1)) if first else range(n - 1)):
            a, b = (v[-1], v[j]) if first else (r[j][j], w[j])
            if not b:
                continue
            c, s = rotation(a, b)
            if first:
                v[-1] = s * b + c * a
                s = -s
            for i in range(j, n):
                x, y = r[j][i], w[i]
                r[j][i] = c * x + s * y
                w[i] = -s * x + c * y
            if abs(a) < abs(b):
                tau = 1.0 / c if abs(c) * 1.7976931348623157e308 > 1.0 else 1.0
                c = 1.0 / tau
                s = sqrt(1.0 - c * c)
                if first:
                    s = -s
            else:
                c = sqrt(1.0 - s * s)
            for i in range(n):
                x, y = q[j][i], q[-1][i]
                q[j][i] = c * x + s * y
                q[-1][i] = -s * x + c * y
            x, y = qtf[j], qtf[-1]
            qtf[j] = c * x + s * y
            qtf[-1] = -s * x + c * y
    r[-1] = w


def hybrid(fun, jac, x, f, diag, factor, xtol, maxfev):
    n = len(x)
    it = nfev = 1
    njev = slow1 = slow2 = fails = good = 0
    auto = diag is None
    fnorm = enorm(f)
    while True:
        a, calls = jac(x, f)
        njev += 1
        nfev += calls
        norms, rd, _, qtf = qrfac(a, f, False)
        if it == 1:
            if auto:
                diag = [v or 1.0 for v in norms]
            xnorm = enorm(scaled(diag, x))
            delta = factor * xnorm or factor
        r = [[0.0] * i + [rd[i]] + [a[j][i] for j in range(i+1, n)] for i in range(n)]
        q = qform(a)
        if auto:
            diag = [max(v, d) for v, d in zip(norms, diag)]
        fresh = True
        while True:
            p = [-v for v in dogleg(r, diag, qtf, delta)]
            trial = [v + d for v, d in zip(x, p)]
            pnorm = enorm(scaled(diag, p))
            if it == 1:
                delta = min(delta, pnorm)
            ft = fun(trial)
            nfev += 1
            fnorm1 = enorm(ft)
            act = 1.0 - square(fnorm1 / fnorm) if fnorm1 < fnorm else -1.0
            w = [qtf[i] + dot(r[i], p, i, n) for i in range(n)]
            t = enorm(w)
            pred = 1.0 - square(t / fnorm) if t < fnorm else 0.0
            ratio = act / pred if pred > 0 else 0.0
            if ratio < 0.1:
                good = 0
                fails += 1
                delta *= 0.5
            else:
                fails = 0
                good += 1
                if ratio >= 0.5 or good > 1:
                    delta = max(delta, pnorm / 0.5)
                if abs(ratio - 1.0) <= 0.1:
                    delta = pnorm / 0.5
            accepted = ratio >= 0.0001
            if accepted:
                x, f, fnorm = trial, ft, fnorm1
                xnorm = enorm(scaled(diag, x))
                it += 1
            slow1 = 0 if act >= 0.001 else slow1 + 1
            slow2 = 0 if act >= 0.1 else slow2 + int(fresh)
            status = 0
            if delta <= xtol * xnorm or fnorm == 0:
                status = 1
            elif slow1 == 10:
                status = 5
            elif slow2 == 5:
                status = 4
            elif 0.1 * max(0.1 * delta, pnorm) <= EPS * xnorm:
                status = 3
            elif nfev >= maxfev:
                status = 2
            if status:
                packed = [v for i, row in enumerate(r) for v in row[i:]]
                return x, f, status, nfev, njev, q, packed, qtf
            if fails == 2:
                break
            qt = [dot(col, ft, 0, n) for col in q]
            v = [divide(s - t, pnorm) for s, t in zip(qt, w)]
            u = [d * divide(d * a, pnorm) for d, a in zip(diag, p)]
            if accepted:
                qtf = qt
            rank_one(r, q, qtf, u, v)
            fresh = False


def unpivot(perm, y):
    x = [0.0] * len(perm)
    for j, k in enumerate(perm):
        x[k] = y[j]
    return x


def qrsolv(r, perm, diag, qtb):
    # Eliminate the extra rows sqrt(par)*D with Givens rotations.
    # S is upper triangular, stored transposed below R, with diagonal sd.
    n = len(perm)
    y = qtb.copy()
    sd = [0.0] * n
    for j in range(n):
        for i in range(j, n):
            r[j][i] = r[i][j]
    for j in range(n):
        if diag[perm[j]]:
            for i in range(j, n):
                sd[i] = 0.0
            sd[j] = diag[perm[j]]
            tail = 0.0
            for k in range(j, n):
                if not sd[k]:
                    continue
                c, s = rotation(r[k][k], sd[k])
                r[k][k] = c * r[k][k] + s * sd[k]
                y[k], tail = c * y[k] + s * tail, -s * y[k] + c * tail
                for i in range(k + 1, n):
                    a, b = r[k][i], sd[i]
                    r[k][i] = c * a + s * b
                    sd[i] = -s * a + c * b
        sd[j] = r[j][j]
        # The original diagonal is restored by lmpar.
    rank = 0
    while rank < n and sd[rank]:
        rank += 1
    for j in range(rank, n):
        y[j] = 0.0
    for j in reversed(range(rank)):
        y[j] = (y[j] - dot(r[j], y, j+1, rank)) / sd[j]
    return unpivot(perm, y), sd


def lmpar(r, perm, diag, qtb, delta, par):
    n = len(perm)
    rank = 0
    while rank < n and r[rank][rank]:
        rank += 1
    y = qtb[:rank] + [0.0] * (n - rank)
    for j in reversed(range(rank)):
        y[j] /= r[j][j]
        for i in range(j):
            y[i] -= r[j][i] * y[j]
    x = unpivot(perm, y)
    dx = scaled(diag, x)
    dxnorm = enorm(dx)
    fp = dxnorm - delta
    if fp <= 0.1 * delta:
        return x, 0.0
    lower = 0.0
    if rank == n:
        w = [diag[k] * (dx[k] / dxnorm) for k in perm]
        for j in range(n):
            w[j] = (w[j] - dot(r[j], w, 0, j)) / r[j][j]
        t = enorm(w)
        lower = ((fp / delta) / t) / t
    gnorm = enorm([dot(r[j], qtb, 0, j+1) / diag[perm[j]] for j in range(n)])
    upper = gnorm / delta or TINY / min(delta, 0.1)
    par = min(max(par, lower), upper) or gnorm / dxnorm
    rd = [r[j][j] for j in range(n)]
    for iteration in range(10):
        if not par:
            par = max(TINY, 0.001 * upper)
        x, sd = qrsolv(r, perm, [sqrt(par) * d for d in diag], qtb)
        for j in range(n):
            r[j][j] = rd[j]
        dx = scaled(diag, x)
        dxnorm = enorm(dx)
        prev, fp = fp, dxnorm - delta
        if abs(fp) <= 0.1 * delta or (lower == 0 and fp <= prev < 0) or iteration == 9:
            return x, par
        w = [diag[k] * (dx[k] / dxnorm) for k in perm]
        for j in range(n):
            w[j] /= sd[j]
            for i in range(j+1, n):
                w[i] -= r[j][i] * w[j]
        t = enorm(w)
        correction = ((fp / delta) / t) / t
        if fp > 0:
            lower = max(lower, par)
        elif fp < 0:
            upper = min(upper, par)
        par = max(lower, par + correction)


def lm(fun, jac, x, f, diag, factor, ftol, xtol, gtol, maxfev):
    n = len(x)
    fnorm = enorm(f)
    par = 0.0
    it = nfev = 1
    njev = 0
    auto = diag is None
    while True:
        r, calls = jac(x, f)
        nfev += calls
        njev += 1
        norms, rd, perm, qtf = qrfac(r, f, True)
        if it == 1:
            if auto:
                diag = [v or 1.0 for v in norms]
            xnorm = enorm(scaled(diag, x))
            delta = factor * xnorm or factor
        gnorm = 0.0
        for j, k in enumerate(perm):
            r[j][j] = rd[j]
            if fnorm and norms[k]:
                s = 0.0
                for i in range(j+1):
                    s += r[j][i] * (qtf[i] / fnorm)
                gnorm = max(gnorm, abs(s / norms[k]))
        if gnorm <= gtol:
            return x, f, 4, nfev, njev, r, perm, qtf
        if auto:
            diag = [max(v, d) for v, d in zip(norms, diag)]
        while True:
            p, par = lmpar(r, perm, diag, qtf, delta, par)
            p = [-a for a in p]
            trial = [v + a for v, a in zip(x, p)]
            pnorm = enorm(scaled(diag, p))
            if it == 1:
                delta = min(delta, pnorm)
            ft = fun(trial)
            nfev += 1
            fnorm1 = enorm(ft)
            act = 1.0 - square(fnorm1 / fnorm) if 0.1 * fnorm1 < fnorm else -1.0
            w = [0.0] * n
            for j, k in enumerate(perm):
                for i in range(j+1):
                    w[i] += r[j][i] * p[k]
            t1 = square(enorm(w) / fnorm)
            t2 = square((sqrt(par) * pnorm) / fnorm)
            pred = t1 + t2 / 0.5
            deriv = -(t1 + t2)
            ratio = act / pred if pred else 0.0
            if ratio <= 0.25:
                t = 0.5 if act >= 0 else 0.5 * deriv / (deriv + 0.5 * act)
                if 0.1 * fnorm1 >= fnorm or t < 0.1:
                    t = 0.1
                delta = t * min(delta, pnorm / 0.1)
                par /= t
            elif not par or ratio >= 0.75:
                delta = pnorm / 0.5
                par *= 0.5
            if ratio >= 0.0001:
                x, f, fnorm = trial, ft, fnorm1
                xnorm = enorm(scaled(diag, x))
                it += 1
            status = 0
            if abs(act) <= ftol and pred <= ftol and 0.5 * ratio <= 1.0:
                status = 1
            if delta <= xtol * xnorm:
                status += 2
            if not status:
                if gnorm <= EPS:
                    status = 8
                elif delta <= EPS * xnorm:
                    status = 7
                elif abs(act) <= EPS and pred <= EPS and 0.5 * ratio <= 1.0:
                    status = 6
                elif nfev >= maxfev:
                    status = 5
            if status:
                return x, f, status, nfev, njev, r, perm, qtf
            if ratio >= 0.0001:
                break


def multiply_add(x, y, total):
    # One rounding as on the pinned Haswell kernels, using the same
    # error-free product as optimize's scaled norm.
    if not x or not y:
        return x * y + total
    if (not 2.0**-900 <= abs(x * y) <= 2.0**1000
            or max(abs(x), abs(y)) > 2.0**995 or not isfinite(total)):
        _unsupported("optimization with extreme-scale fused products")
    p, e = _lb_two_prod(x, y)
    return fsum((p, e, total))


def covariance(r, perm):
    # leastsq's inverse upper factor, then permute its rows before
    # forming the symmetric product. Singular factors have no covariance.
    n = len(perm)
    if any(not r[j][j] for j in range(n)):
        return None
    # The oracle switches to a blocked triangular solve across 64-column
    # panels. Independent panels need no such solve. Avoid substituting an
    # unblocked update when there is a nonzero off-diagonal block.
    for j in range(n):
        if any(r[j][:j // 64 * 64]):
            _unsupported("root method='lm' covariance requiring blocked trtri")
    inv = [[0.0] * n for _ in perm]
    for j in range(n):
        inv[j][j] = 1.0 / r[j][j]
        for k in range(j):
            for i in range(k + 1):
                # dtrmv fuses the complete 16-row groups above the diagonal.
                if i < (k // 16) * 16:
                    inv[i][j] = multiply_add(inv[i][k], r[j][k], inv[i][j])
                else:
                    inv[i][j] += inv[i][k] * r[j][k]
        for i in range(j):
            inv[i][j] *= -inv[j][j]
    # The symmetric product on the pinned wheel accumulates with FMA.
    a = unpivot(perm, inv)
    cov = np.empty((n, n))
    for i in range(n):
        for j in range(i + 1):
            total = 0.0
            for x, y in zip(a[i], a[j]):
                total = multiply_add(x, y, total)
            cov[i, j] = cov[j, i] = total
    return cov


def workspace(m, n):
    # Column lists (boxed doubles), QR factors, differences, covariance,
    # returned arrays and vector temporaries, including list headers.
    _admit(128 * m * n + 256 * n * n + 2048 * (n + m), "MINPACK")


def root(fun, x0, args, method, jac, tol, callback, options):
    meth = method.lower()
    if meth not in ('hybr', 'lm'):
        if meth in ('df-sane', 'broyden1', 'broyden2', 'anderson', 'linearmixing',
                    'diagbroyden', 'excitingmixing', 'krylov'):
            _unsupported("root's method %r" % method)
        raise ValueError(f'Unknown solver {method}')
    if not isinstance(args, tuple):
        args = (args,)
    if callback is not None:
        warn(f'Method {method} does not accept callback.', RuntimeWarning, stacklevel=2)
    if not callable(jac):
        if jac:
            fun = MemoizeJac(fun)
            jac = fun.derivative
        else:
            jac = None
    opts = {} if options is None else dict(options)
    if tol is not None:
        opts.setdefault('xtol', tol)
    return solve(fun, x0, args, meth, jac, **opts)


def solve(fun, x0, args, meth, jac, col_deriv=False, xtol=1.49012e-08,
          eps=None, factor=100, diag=None, **opts):
    hybr = meth == 'hybr'
    if hybr:
        maxfev = opts.pop('maxfev', 0)
        band = opts.pop('band', None)
    else:
        maxfev = opts.pop('maxiter', 0)
        ftol = opts.pop('ftol', 1.49012e-08)
        gtol = opts.pop('gtol', 0.0)
        band = None
    _check_unknown_options(opts)
    x0 = np.asarray(x0).flatten()
    n = len(x0)
    if not n or np.iscomplexobj(x0):
        _unsupported("root with empty or complex x0")
    if maxfev != int(maxfev):
        _unsupported("root with non-integer evaluation limit")
    if not maxfev:
        maxfev = (200 if jac is None else 100) * (n + 1)
    if maxfev < 0 or factor <= 0 or xtol < 0 or (not hybr and min(ftol, gtol) < 0):
        _unsupported("root with invalid MINPACK parameters")
    if diag is not None:
        diag = np.asarray(diag, dtype=float)
        if diag.shape != (n,) or not np.all(diag > 0) or not np.all(np.isfinite(diag)):
            _unsupported("root with invalid diag")
        diag = diag.tolist()
    f0 = np.atleast_1d(fun(x0.copy(), *args))
    m = f0.size
    if f0.ndim != 1 and (not hybr or n == 1):
        raise error("Result from function call is not a proper array of floats.")
    if hybr and f0.shape != (n,):
        if n == 1:
            raise ValueError("The array returned by a function changed size between calls")
        raise TypeError("fsolve: there is a mismatch between the input and output shape of the "
                        f"'func' argument '_wrapped_fun'. Shape should be {(n,)} but it is {f0.shape}.")
    if not hybr and n > m:
        raise TypeError(f"Improper input: func input vector length N={n} must"
                        f" not exceed func output vector length M={m}")
    if np.iscomplexobj(f0):
        _unsupported("root with complex residual")
    workspace(m, n)
    if jac is not None:
        shape = (n, m) if col_deriv else (m, n)
        check = np.atleast_1d(jac(x0.copy(), *args))
        if check.shape != shape and shape[0] != 1 and shape[1] != 1:
            name = 'fsolve' if hybr else 'leastsq'
            arg = 'fprime' if hybr else 'Dfun'
            fn = getattr(jac, '__name__', None)
            suffix = f" '{fn}'" if fn else ''
            raise TypeError(f"{name}: there is a mismatch between the input and output "
                            f"shape of the '{arg}' argument{suffix}. Shape should be {shape} but it is {check.shape}.")
    elif eps is None:
        eps = np.finfo(f0.dtype).eps if np.issubdtype(f0.dtype, np.inexact) else EPS
    ml = mu = n - 1
    if band is not None and jac is None:
        ml, mu = band[:2]
        if ml < 0:
            ml = n - 1
        if mu < 0:
            mu = n - 1
    stride = min(n, ml + mu + 1)

    def residual(x):
        y = np.atleast_1d(fun(np.array(x), *args))
        if y.shape != (m,):
            raise ValueError("The array returned by a function changed size between calls")
        return y.astype(float).tolist()

    def derivative(x, f):
        if jac is not None:
            a = np.asarray(jac(np.array(x), *args), dtype=float)
            if a.ndim not in (1, 2):
                raise error("Result from function call is not a proper array of floats.")
            if a.size != m * n:
                raise ValueError("The array returned by a function changed size between calls")
            a = a.reshape(shape)
            return (a if col_deriv else a.T).tolist(), 0
        h = sqrt(max(EPS, eps))
        steps = [h * abs(v) or h for v in x]
        a = [[0.0] * m for _ in range(n)]
        for k in range(stride):
            trial = x.copy()
            for j in range(k, n, stride):
                trial[j] += steps[j]
            y = residual(trial)
            for j in range(k, n, stride):
                for i in range(m):
                    if stride == n or j - mu <= i <= j + ml:
                        a[j][i] = (y[i] - f[i]) / steps[j]
        return a, stride

    x = x0.astype(float).tolist()
    residual(x)  # _minpack checks the result before the first iteration.
    f = residual(x)
    if hybr:
        x, f, status, nf, nj, a, r, qtf = hybrid(residual, derivative, x, f, diag, factor, xtol, maxfev)
        message = HYBR_MESSAGES[status].format(xtol=xtol, maxfev=maxfev)
        sol = OptimizeResult(x=np.array(x), success=status == 1, status=status, method=meth)
    else:
        x, f, status, nf, nj, a, perm, qtf = lm(residual, derivative, x, f, diag, factor, ftol, xtol, gtol, maxfev)
        message = LM_MESSAGES[status].format(xtol=xtol, ftol=ftol, gtol=gtol, maxfev=maxfev)
        success = status in (1, 2, 3, 4)
        cov = covariance(a, perm) if success else None
        sol = OptimizeResult(x=np.array(x), message=message, status=status, success=success,
                             cov_x=cov, fun=np.array(f), method=meth)
    sol.nfev = nf + 2
    if jac is not None:
        sol.njev = nj
    sol.fjac = np.array(a)
    if hybr:
        sol.r = np.array(r)
    else:
        sol.ipvt = np.array(perm, dtype=np.int32)
    sol.qtf = np.array(qtf)
    if hybr:
        sol.fun = np.array(f)
        sol.message = message
    return sol


HYBR_MESSAGES = {
    0: 'Improper input parameters were entered.',
    1: 'The solution converged.',
    2: 'The number of calls to function has reached maxfev = {maxfev}.',
    3: 'xtol={xtol:f} is too small, no further improvement in the approximate\n solution is possible.',
    4: 'The iteration is not making good progress, as measured by the \n improvement from the last five Jacobian evaluations.',
    5: 'The iteration is not making good progress, as measured by the \n improvement from the last ten iterations.',
}


LM_MESSAGES = {
    0: 'Improper input parameters.',
    1: 'Both actual and predicted relative reductions in the sum of squares\n  are at most {ftol:f}',
    2: 'The relative error between two consecutive iterates is at most {xtol:f}',
    3: 'Both actual and predicted relative reductions in the sum of squares\n  are at most {ftol:f} and the relative error between two consecutive iterates is at \n  most {xtol:f}',
    4: 'The cosine of the angle between func(x) and any column of the\n  Jacobian is at most {gtol:f} in absolute value',
    5: 'Number of calls to function has reached maxfev = {maxfev}.',
    6: 'ftol={ftol:f} is too small, no further reduction in the sum of squares\n  is possible.',
    7: 'xtol={xtol:f} is too small, no further improvement in the approximate\n  solution is possible.',
    8: 'gtol={gtol:f} is too small, func(x) is orthogonal to the columns of\n  the Jacobian to machine precision.',
}
