"""Weighted rules for scipy.integrate.quad.

Ported from QUADPACK (public domain) via SciPy 1.18.1's C translation
scipy/integrate/__quadpack.c and wrapper _quadpack_py.py (BSD-3-Clause,
see NOTICE.md). Imported by quad only when a weight is requested.

The integrals over a finite range are computed by a compiled kernel (_packs/transforms_oscillatory_weighted.py), which is
right where QUADPACK isn't in the cases listed in engine/algo-transforms-oscillatory-weighted/SPEC.md. The rules below are
for when the kernel can't be loaded (no connection), for NaN and infinite parameters, and for an infinite range (_qawfe),
which is QUADPACK's own procedure with its estimates and warnings.
"""
import math
import warnings
from operator import index
import numpy as np
from scipy.integrate import (_EPS, _TINY, _HUGE, _qags, _qelg, _qk, _qk15i,
                             _qpsrt, _QUAD_MSGS, IntegrationWarning)


# dqk15w tabulates fewer digits than dqk15i. Do not merge the two tables.
_XGK = (0.9914553711208126, 0.9491079123427585, 0.8648644233597691, 0.7415311855993944,
        0.5860872354676911, 0.4058451513773972, 0.2077849550078985, 0.0)
_WGK = (0.02293532201052922, 0.06309209262997855, 0.1047900103222502, 0.1406532597155259,
        0.1690047266392679, 0.1903505780647854, 0.2044329400752989, 0.2094821410847278)
_WG = (0.1294849661688697, 0.2797053914892767, 0.3818300505051189, 0.4179591836734694)


def _qk15w(f, w, a, b):
    return _qk(lambda x: f(x) * w(x), a, b, _XGK, _WGK, _WG) + (15,)


# cos(k*pi/24), k=1,...,11
_X = (0.991444861373810411144557526928563, 0.965925826289068286749743199728897,
      0.923879532511286756128183189396788, 0.866025403784438646763723170752936,
      0.793353340291235164579776961501299, 0.707106781186547524400844362104849,
      0.608761429008720639416097542898164, 0.5, 0.382683432365089771728459984030399,
      0.258819045102520762348898837624048, 0.130526192220051591548406227895489)


def _qcheb(sample, half):
    """Degree 12 and 24 Chebyshev expansions in dqcheb's evaluation order."""
    x = _X
    fval = [0.0] * 25
    fval[0] = sample(half, 0.5)
    fval[12] = sample(0.0, 1.0)
    fval[24] = sample(-half, 0.5)
    for i in range(1, 12):
        u = half * x[i - 1]
        fval[i] = sample(u, 1.0)
        fval[24 - i] = sample(-u, 1.0)
    cheb12 = [0.0] * 13
    cheb24 = [0.0] * 25
    v = [0.0] * 12
    for i in range(12):
        j = 24 - i
        v[i] = fval[i] - fval[j]
        fval[i] = fval[i] + fval[j]
    alam1 = v[0] - v[8]
    alam2 = x[5] * (v[2] - v[6] - v[10])
    cheb12[3] = alam1 + alam2
    cheb12[9] = alam1 - alam2
    alam1 = v[1] - v[7] - v[9]
    alam2 = v[3] - v[5] - v[11]
    alam = x[2] * alam1 + x[8] * alam2
    cheb24[3] = cheb12[3] + alam
    cheb24[21] = cheb12[3] - alam
    alam = x[8] * alam1 - x[2] * alam2
    cheb24[9] = cheb12[9] + alam
    cheb24[15] = cheb12[9] - alam
    part1 = x[3] * v[4]
    part2 = x[7] * v[8]
    part3 = x[5] * v[6]
    alam1 = v[0] + part1 + part2
    alam2 = x[1] * v[2] + part3 + x[9] * v[10]
    cheb12[1] = alam1 + alam2
    cheb12[11] = alam1 - alam2
    alam = x[0] * v[1] + x[2] * v[3] + x[4] * v[5] + x[6] * v[7] + x[8] * v[9] + x[10] * v[11]
    cheb24[1] = cheb12[1] + alam
    cheb24[23] = cheb12[1] - alam
    alam = x[10] * v[1] - x[8] * v[3] + x[6] * v[5] - x[4] * v[7] + x[2] * v[9] - x[0] * v[11]
    cheb24[11] = cheb12[11] + alam
    cheb24[13] = cheb12[11] - alam
    alam1 = v[0] - part1 + part2
    alam2 = x[9] * v[2] - part3 + x[1] * v[10]
    cheb12[5] = alam1 + alam2
    cheb12[7] = alam1 - alam2
    alam = x[4] * v[1] - x[8] * v[3] - x[0] * v[5] - x[10] * v[7] + x[2] * v[9] + x[6] * v[11]
    cheb24[5] = cheb12[5] + alam
    cheb24[19] = cheb12[5] - alam
    alam = x[6] * v[1] - x[2] * v[3] - x[10] * v[5] + x[0] * v[7] - x[8] * v[9] - x[4] * v[11]
    cheb24[7] = cheb12[7] + alam
    cheb24[17] = cheb12[7] - alam
    for i in range(6):
        j = 12 - i
        v[i] = fval[i] - fval[j]
        fval[i] = fval[i] + fval[j]
    alam1 = v[0] + x[7] * v[4]
    alam2 = x[3] * v[2]
    cheb12[2] = alam1 + alam2
    cheb12[10] = alam1 - alam2
    cheb12[6] = v[0] - v[4]
    alam = x[1] * v[1] + x[5] * v[3] + x[9] * v[5]
    cheb24[2] = cheb12[2] + alam
    cheb24[22] = cheb12[2] - alam
    alam = x[5] * (v[1] - v[3] - v[5])
    cheb24[6] = cheb12[6] + alam
    cheb24[18] = cheb12[6] - alam
    alam = x[9] * v[1] - x[5] * v[3] + x[1] * v[5]
    cheb24[10] = cheb12[10] + alam
    cheb24[14] = cheb12[10] - alam
    for i in range(3):
        j = 6 - i
        v[i] = fval[i] - fval[j]
        fval[i] = fval[i] + fval[j]
    cheb12[4] = v[0] + x[7] * v[2]
    cheb12[8] = fval[0] - x[7] * fval[2]
    alam = x[3] * v[1]
    cheb24[4] = cheb12[4] + alam
    cheb24[20] = cheb12[4] - alam
    alam = x[7] * fval[1] - fval[3]
    cheb24[8] = cheb12[8] + alam
    cheb24[16] = cheb12[8] - alam
    cheb12[0] = fval[0] + fval[2]
    alam = fval[1] + fval[3]
    cheb24[0] = cheb12[0] + alam
    cheb24[24] = cheb12[0] - alam
    cheb12[12] = v[0] - v[2]
    cheb24[12] = cheb12[12]
    for coeff in (cheb12, cheb24):
        scale = 2.0 / (len(coeff) - 1)
        for i in range(1, len(coeff) - 1):
            coeff[i] *= scale
        coeff[0] *= 0.5 * scale
        coeff[-1] *= 0.5 * scale
    return cheb12, cheb24


def _qc25c(f, a, b, c):
    cc = (2.0 * c - b - a) / (b - a)
    if abs(cc) >= 1.1:
        return _qk15w(f, lambda x: 1.0 / (x - c), a, b)
    centre = 0.5 * (b + a)
    low, high = _qcheb(lambda u, w: w * f(centre + u), 0.5 * (b - a))
    # A distinct pole can round onto an endpoint in normalized coordinates.
    # Keep the IEEE infinities of dqc25c's log and division in the recurrence.
    if abs(cc) == 1:
        m0 = -cc * math.inf
    else:
        m0 = math.log(abs((1.0 - cc) / (1.0 + cc)))
    m1 = 2.0 + cc * m0
    r12 = low[0] * m0 + low[1] * m1
    r24 = high[0] * m0 + high[1] * m1
    for k in range(2, 25):
        m0, m1 = m1, 2.0 * cc * m1 - m0
        if k % 2:
            m1 -= 4.0 / ((k - 1) * (k - 1) - 1.0)
        if k < 13:
            r12 += low[k] * m1
        r24 += high[k] * m1
    return r24, abs(r24 - r12), None, None, 25


def _power(base, exponent):
    # C pow returns infinity on overflow. The resulting nonfinite moments
    # still go through the ordinary error estimates and subdivision tests.
    try:
        return base ** exponent
    except OverflowError:
        return math.inf


def _qmomo(alpha, log, right):
    """Modified moments of (1+x)**alpha and its logarithmic variant."""
    a1, a2 = alpha + 1.0, alpha + 2.0
    factor = _power(2.0, a1)
    r = [factor / a1]
    r.append(r[0] * alpha / a2)
    for k in range(2, 25):
        r.append(-(factor + k * (k - a2) * r[k - 1]) / ((k - 1) * (k + a1)))
    g = []
    if log:
        g.append(-r[0] / a1)
        g.append(-(factor + factor) / (a2 * a2) - g[0])
        for k in range(2, 25):
            g.append(-(k * (k - a2) * g[k - 1] - k * r[k - 1] + (k - 1) * r[k]) / ((k - 1) * (k + a1)))
    if right:
        for moments in (r, g):
            for i in range(1, len(moments), 2):
                moments[i] = -moments[i]
    return r, g


def _dot(coeff, moments):
    result = 0.0
    for i in range(len(coeff)):
        result += coeff[i] * moments[i]
    return result


def _algebraic(f, a, b, alpha, beta, loga, logb):
    left = _qmomo(alpha, loga, False)
    right = _qmomo(beta, logb, True)

    def weight(x):
        w = _power(x - a, alpha) * _power(b - x, beta)
        if loga:
            w *= math.log(x - a)
        if logb:
            w *= math.log(b - x)
        return w

    def qc25s(lo, hi):
        centre = 0.5 * (hi + lo)
        half = 0.5 * (hi - lo)
        if lo == a and (alpha != 0 or loga):
            r, g = left
            fix, sign, power, log = b - centre, -1, beta, logb
            exponent = alpha
        elif hi == b and (beta != 0 or logb):
            r, g = right
            fix, sign, power, log = centre - a, 1, alpha, loga
            exponent = beta
        else:
            return _qk15w(f, weight, lo, hi)

        def sample(u, w):
            dist = fix + sign * u
            val = w * f(centre + u) * _power(dist, power)
            return val * math.log(dist) if log else val

        low, high = _qcheb(sample, half)
        val = _dot(high, r)
        err = val - _dot(low, r)
        if g:
            dc = math.log(hi - lo)
            term = _dot(high, g)
            val = val * dc + term
            err = abs(err * dc) + abs(term - _dot(low, g))
        scale = _power(half, exponent + 1)
        return val * scale, abs(err) * scale, None, None, 25

    return qc25s


def _qaw(rule, a, b, epsabs, epsrel, limit, c):
    """dqawce (pole at c) and dqawse (c is None), without extrapolation."""
    alist = [0.0] * (limit + 1)
    blist = [0.0] * (limit + 1)
    rlist = [0.0] * (limit + 1)
    elist = [0.0] * (limit + 1)
    iord = [0] * (limit + 1)
    alist[1], blist[1], iord[1] = a, b, 1
    neval = ier = iroff1 = iroff2 = 0
    area = errsum = 0.0
    maxerr = 1
    if c is not None:
        area, errsum, _, _, neval = rule(a, b)
        rlist[1], elist[1] = area, errsum
        if limit == 1 or errsum < min(0.01 * abs(area), max(epsabs, epsrel * abs(area))):
            return area, errsum, neval, int(limit == 1), 1, alist, blist, rlist, elist, iord
    for last in range(2, limit + 1):
        lo, hi = alist[maxerr], blist[maxerr]
        mid = 0.5 * (lo + hi)
        if c is not None and lo < c < hi:
            mid = 0.5 * (c + hi) if c <= mid else 0.5 * (lo + c)
        val1, err1, _, asc1, nev1 = rule(lo, mid)
        val2, err2, _, asc2, nev2 = rule(mid, hi)
        neval += nev1 + nev2
        val, err = val1 + val2, err1 + err2
        errsum = errsum + err - elist[maxerr]
        area = area + val - rlist[maxerr]
        interior = (lo != a and hi != b) if c is None else (nev1 == nev2 == 15)
        if interior and asc1 != err1 and asc2 != err2:
            if abs(rlist[maxerr] - val) < 1e-5 * abs(val) and err >= 0.99 * elist[maxerr]:
                iroff1 += 1
            if last > 10 and err > elist[maxerr]:
                iroff2 += 1
        done = errsum <= max(epsabs, epsrel * abs(area))
        if c is None and last == 2:
            if limit == 2:
                ier = 1
        elif not done:
            if iroff1 >= 6 and iroff2 > 20:
                ier = 2
            if last == limit:
                ier = 1
            if c is None and (iroff1 >= 6 or iroff2 >= 20):
                ier = 2
            if max(abs(lo), abs(hi)) <= (1 + 100 * _EPS) * (abs(mid) + 1000 * _TINY):
                ier = 3
        i, j = (last, maxerr) if err2 > err1 else (maxerr, last)
        alist[i], blist[i], rlist[i], elist[i] = lo, mid, val1, err1
        alist[j], blist[j], rlist[j], elist[j] = mid, hi, val2, err2
        maxerr, _, _ = _qpsrt(limit, last, maxerr, elist, iord, 1)
        if done or ier:
            break
    result = 0.0
    for k in range(1, last + 1):
        result += rlist[k]
    return result, errsum, neval, ier, last, alist, blist, rlist, elist, iord


def _moments(p):
    """dqc25f's even cosine and odd sine moments, interleaved."""
    p2 = p * p
    p22 = p2 + 2.0
    s, c = math.sin(p), math.cos(p)
    even = [2 * s / p, (8 * c + (p2 + p2 - 8) * s / p) / p2,
            (32 * (p2 - 12) * c + 2 * ((p2 - 80) * p2 + 192) * s / p) / (p2 * p2)]
    odd = [2 * (s - p * c) / p2, (18 - 48 / p2) * s / p2 + (-2 + 48 / p2) * c / p]
    for v, start, ac, const in ((even, 6, -8 * c, 24 * p * s), (odd, 5, -8 * s, -24 * p * c)):
        if p > 24:
            # Forward recurrence is stable here.
            for n in range(start - 2, 23, 2):
                n2 = n * n
                v.append(((n2 - 4) * (2 * (p22 - n2 - n2) * v[-1] + ac)
                          + const - p2 * (n + 1) * (n + 2) * v[-2]) / (p2 * (n - 1) * (n - 2)))
            continue
        # Boundary value problem. Preserve the C translation's last row,
        # pivoting and order of the two back-substitution terms.
        d, lower, upper, rhs = [], [], [], []
        for i in range(25):
            n = start + 2 * i
            n2 = n * n
            d.append(-2.0 * (n2 - 4) * (p22 - n2 - n2))
            upper.append((n - 1) * (n - 2) * p2)
            lower.append((n + 3) * (n + 4) * p2)
            rhs.append(const + (n2 - 4) * ac)
        rhs[0] -= (start + 1) * (start + 2) * p2 * v[-1]
        if start == 6:
            t = p * s
            end = (((((210 * p2 - 1) * c - (105 * p2 - 63) * t) / n2
                     - (1 - 15 * p2) * c + 15 * t) / n2 - c + 3 * t) / n2 - c) / n2
        else:
            t = p * c
            end = (((((105 * p2 - 63) * t + (210 * p2 - 1) * s) / n2
                     + (15 * p2 - 1) * s - 15 * t) / n2 - 3 * t - s) / n2 - s) / n2
        rhs[24] -= 2 * end * p2 * (n - 1) * (n - 2)
        for i in range(23):
            if abs(d[i]) >= abs(lower[i]):
                factor = lower[i] / d[i]
                d[i + 1] -= factor * upper[i]
                rhs[i + 1] -= factor * rhs[i]
                lower[i] = 0.0
            else:
                factor = d[i] / lower[i]
                d[i] = lower[i]
                temp = d[i + 1]
                d[i + 1] = upper[i] - factor * temp
                lower[i] = upper[i + 1]
                upper[i + 1] = -factor * lower[i]
                upper[i] = temp
                rhs[i], rhs[i + 1] = rhs[i + 1], rhs[i] - factor * rhs[i + 1]
        rhs[24] /= d[24]
        rhs[23] = (rhs[23] - upper[23] * rhs[24]) / d[23]
        for i in range(22, -1, -1):
            rhs[i] = (rhs[i] - upper[i] * rhs[i + 1] - lower[i] * rhs[i + 2]) / d[i]
        v.extend(rhs)
    return [odd[i // 2] if i % 2 else even[i // 2] for i in range(25)]


_side = None


def _kernel():
    """The kernel's Python side, or None if it can't be loaded now."""
    global _side
    if _side is None:
        try:
            from _packs import transforms_oscillatory_weighted as side
            side.load()
            _side = side
        except (ImportError, RuntimeError):
            pass
    return _side


def _moment_table(maxp1, wopts):
    """The caller's moments: how many levels, and their array (None: there are none)."""
    table = None
    count = 0
    if wopts is not None:
        count, table = wopts[0], wopts[1]
        count = _workspace_int(count)
        if isinstance(table, np.ndarray) and not np.can_cast(table.dtype, float):
            raise TypeError("Cannot cast array data from %r to dtype('float64') according to the rule 'safe'"
                            % table.dtype)
        table = np.ascontiguousarray(table, dtype=float)
        if table.ndim < 2:
            raise ValueError("object of too small depth for desired array")
        if table.ndim > 2:
            raise ValueError("object too deep for desired array")
        if table.shape != (25, maxp1):
            raise error("Chebyshev moment array has the wrong size.")
        if count < 0 or count > maxp1:
            raise ValueError("Invalid Chebyshev moment count.")
        if not table.flags.writeable:
            table = table.copy()
    return count, table


def _oscillatory(f, omega, sine, maxp1, count, table):
    # Cache a column per subdivision level. The last column is scratch.
    cache = []

    def qc25f(a, b, level, reuse):
        nonlocal count
        centre, half = 0.5 * (a + b), 0.5 * (b - a)
        p = omega * half
        if p <= 2:
            trig = math.sin if sine else math.cos
            return _qk15w(f, lambda x: trig(omega * x), a, b)
        if level < count or reuse:
            # dqc25f resets the column index to zero when the two
            # half intervals exhaust the supplied moment workspace.
            column = level if level < count else 0
            moments = cache[column] if table is None else table[:, column].tolist()
        else:
            moments = _moments(p)
            if table is not None:
                table[:, min(count, maxp1 - 1)] = moments
            elif count < len(cache):
                cache[count] = moments
            else:
                cache.append(moments)
            if count < maxp1 - 1:
                count += 1

        low, high = _qcheb(lambda u, w: w * f(centre + u), half)
        c12 = low[12] * moments[12]
        s12 = 0.0
        for k in range(10, -1, -2):
            c12 += low[k] * moments[k]
            s12 += low[k + 1] * moments[k + 1]
        c24 = high[24] * moments[24]
        s24 = 0.0
        mag = abs(high[24])
        for k in range(22, -1, -2):
            c24 += high[k] * moments[k]
            s24 += high[k + 1] * moments[k + 1]
            mag = mag + abs(high[k]) + abs(high[k + 1])
        ec, es = abs(c24 - c12), abs(s24 - s12)
        c = half * math.cos(centre * omega)
        s = half * math.sin(centre * omega)
        if sine:
            val, err = c * s24 + s * c24, abs(c * es) + abs(s * ec)
        else:
            val, err = c * c24 - s * s24, abs(c * ec) + abs(s * es)
        return val, err, mag * half, _HUGE, 25

    def workspace():
        # Reuse a supplied C-contiguous double array, including unused columns.
        out = table
        if out is None:
            out = np.zeros((25, maxp1))
            for i, column in enumerate(cache):
                out[:, i] = column
        return count, out

    return qc25f, workspace


class error(Exception):
    """Invalid QUADPACK workspace."""


def _qawfe(f, a, omega, sine, epsabs, limit, maxp1, limlst):
    """Fourier integral over successive odd half-period multiples."""
    values = [0.0] * limlst
    errors = [0.0] * limlst
    codes = [0] * limlst
    val = err = 0.0
    neval = ier = 0
    if omega == 0:
        if not sine:
            # (dqawfe integrates from 0 here, whatever a is: design/python-deviations.md)
            val, err, neval, ier = _qags(lambda u, v: _qk15i(f, a, 1, u, v),
                                         0.0, 1.0, epsabs, 0.0, limit, 1)[:4]
        values[0], errors[0], codes[0] = val, err, ier
        return val, err, neval, ier, 1, values, errors, codes
    rule, _ = _oscillatory(f, abs(omega), sine, maxp1, 0, None)
    cycle = (2 * int(abs(omega)) + 1.0) * math.pi / abs(omega)
    b = a + cycle
    psum = [0.0] * 53
    res3la = [0.0] * 4
    p1 = 1.0 - 0.9
    eps = initial = epsabs * p1 if epsabs > _TINY / p1 else epsabs
    fact = 1.0
    correc = errsum = 0.0
    n = nres = ktmin = 0
    direct = False
    for i in range(limlst):
        part, e, nev, code = _qags(rule, a, b, eps * fact, 0.0, limit, 0, omega=abs(omega), extra={})[:4]
        if sine and omega < 0:
            part = -part
        values[i], errors[i], codes[i] = part, e, code
        neval += nev
        fact *= 0.9
        errsum += e
        tail = errsum + 50 * abs(part)
        if i >= 5 and tail <= epsabs:
            direct = True
            break
        correc = max(correc, e)
        if code:
            eps = max(initial, correc * p1)
            ier = 7
        if i >= 5 and ier == 7 and tail <= 10 * correc:
            direct = True
            break
        n += 1
        psum[n] = psum[n - 1] + part if i else part
        if i >= 2:
            if i + 1 == limlst:
                ier = 1
            n, reseps, abseps, nres = _qelg(n, psum, res3la, nres)
            ktmin += 1
            if ktmin >= 15 and err <= 0.001 * tail:
                ier = 4
            if abseps <= err or i == 2:
                val, err, ktmin = reseps, abseps, 0
                if err + 10 * correc <= epsabs or err <= epsabs <= 10 * correc:
                    break
            if ier not in (0, 7):
                break
        a, b = b, b + cycle
    err += 10 * correc
    if ier and not direct:
        if (val == 0 or psum[n] == 0) and err > errsum:
            direct = True
        elif psum[n] != 0:
            if val == 0 or err / abs(val) > tail / abs(psum[n]):
                direct = True
            elif ier != 7:
                err += 50 * abs(part)
    if direct:
        val, err = psum[n], tail
    return val, err, neval, ier, i + 1, values, errors, codes


def _workspace_int(value):
    # QUADPACK's wrapper parses these options as signed C ints.
    value = index(value)
    if not -2**63 <= value < 2**63:
        raise OverflowError("Python int too large to convert to C long")
    if value < -2**31:
        raise OverflowError("signed integer is less than minimum")
    if value >= 2**31:
        raise OverflowError("signed integer is greater than maximum")
    return value


def _real(x):
    if not (isinstance(x, (int, float)) or hasattr(x, "__float__") or hasattr(x, "__index__")):
        raise TypeError("must be real number, not %s" % type(x).__name__)
    return float(x)


def weighted(f, a, b, epsabs, epsrel, limit, weight, wvar, wopts, maxp1, limlst, full_output, flip, extra):
    """Return the adaptive work arrays, or a finished Fourier integral."""
    infinite = a == -math.inf or b == math.inf
    limit = _workspace_int(limit)
    if weight in ("sin", "cos"):
        sine = weight == "sin"
        omega = _real(wvar)
        if a == -math.inf and b == math.inf:
            raise ValueError("Cannot integrate with this weight from -Inf to +Inf.")
        maxp1 = _workspace_int(maxp1)
        if maxp1 < 1:
            raise ValueError("Chebyshev moment limit maxp1 must be >=1.")
        if infinite:
            if epsabs <= 0:
                raise ValueError("Sine or cosine weighted integrals with infinite domain must have 'epsabs'>0.")
            limlst = _workspace_int(limlst)
            if limlst < 3:
                raise ValueError("Cycle limit limlst must be >=3.")
            if a == -math.inf:
                original = f
                f = lambda x: -original(-x) if sine else original(-x)
                a = -b
            val, err, neval, ier, lst, values, errors, codes = _qawfe(f, a, omega, sine, epsabs, limit, maxp1, limlst)
            out = (-val if flip else val, err)
            if full_output:
                info = {"neval": neval, "lst": lst, "rslst": np.array(values), "erlst": np.array(errors),
                        "ierlst": np.array(codes, dtype=np.int32)}
                out += (info,)
            if ier:
                msg = _CYCLE_MSGS.get(ier, _QUAD_MSGS.get(ier, "Unknown error."))
                if omega == 0 and a != 0 and ier in _QUAD_MSGS:
                    # (there are no cycles; from 0 the text stays SciPy's)
                    msg = _QUAD_MSGS[ier] % limit if ier == 1 else _QUAD_MSGS[ier]
                if full_output:
                    return out + (msg, _EXPLAIN.copy())
                warnings.warn(msg, IntegrationWarning, stacklevel=3)
            return out
        count, table = _moment_table(maxp1, wopts)
        side = _kernel()
        r = side and side.finite(f, a, b, weight, omega, 0, epsabs, epsrel, limit,
                                 full_output or table is not None)
        if r:
            r, level, moments = r
            if full_output and table is None:
                table = np.zeros((25, maxp1))
            if table is not None:
                # (SciPy keeps what doesn't fit in the last column)
                for column in moments[count:]:
                    table[:, min(count, maxp1 - 1)] = column
                    count = min(count + 1, maxp1 - 1)
            if full_output:
                extra.update(nnlog=level, momcom=count, chebmo=table)
            return r
        rule, workspace = _oscillatory(f, abs(omega), sine, maxp1, count, table)
        r = _qags(rule, a, b, epsabs, epsrel, limit, 0, omega=abs(omega), extra=extra)
        if full_output:
            extra["momcom"], extra["chebmo"] = workspace()
        return (-r[0],) + r[1:] if sine and omega < 0 else r
    if weight not in ("cauchy", "alg", "alg-loga", "alg-logb", "alg-log"):
        raise ValueError("%s not a recognized weighting function." % weight)
    if infinite:
        raise ValueError("Cannot integrate with this weight over an infinite interval.")
    if weight == "cauchy":
        c = _real(wvar)
        if c == a or c == b:
            raise ValueError("Parameter 'wvar' must not equal integration limits 'a' or 'b'.")
        side = _kernel()
        r = side and side.finite(f, a, b, weight, c, 0, epsabs, epsrel, limit, full_output)
        return r[0] if r else _qaw(lambda u, v: _qc25c(f, u, v, c), a, b, epsabs, epsrel, limit, c)
    if (isinstance(wvar, (str, bytes, bytearray, dict)) or
            not hasattr(wvar, "__len__") or not hasattr(wvar, "__getitem__")):
        raise TypeError("argument 4 must be 2-item tuple, not %s" % ("None" if wvar is None else type(wvar).__name__))
    size = len(wvar)
    if size != 2:
        kind = "tuple" if isinstance(wvar, tuple) else "sequence"
        raise TypeError("argument 4 must be %s of length 2, not %d" % (kind, size))
    alpha, beta = _real(wvar[0]), _real(wvar[1])
    if min(alpha, beta) < -1:
        raise ValueError("wvar parameters (alpha, beta) must both be >= -1.")
    if min(alpha, beta) == -1 or limit < 2:
        raise ValueError("The input is invalid.")
    side = _kernel()
    r = side and side.finite(f, a, b, weight, alpha, beta, epsabs, epsrel, limit, full_output)
    if r:
        return r[0]
    rule = _algebraic(f, a, b, alpha, beta, weight in ("alg-loga", "alg-log"), weight in ("alg-logb", "alg-log"))
    return _qaw(rule, a, b, epsabs, epsrel, limit, None)


_CYCLE_MSGS = {
    1: "The maximum number of cycles allowed has been achieved., e.e.\n  of subintervals (a+(k-1)c, a+kc) "
       "where c = (2*int(abs(omega)+1))\n  *pi/abs(omega), for k = 1, 2, ..., lst.  One can allow more "
       "cycles by increasing the value of limlst.  Look at info['ierlst'] with full_output=1.",
    4: "The extrapolation table constructed for convergence acceleration\n  of the series formed by the "
       "integral contributions over the cycles, \n  does not converge to within the requested accuracy.  "
       "Look at \n  info['ierlst'] with full_output=1.",
    7: "Bad integrand behavior occurs within one or more of the cycles.\n  Location and type of the "
       "difficulty involved can be determined from \n  the vector info['ierlist'] obtained with "
       "full_output=1.",
}


_EXPLAIN = {
    1: "The maximum number of subdivisions (= limit) has been \n  achieved on this cycle.",
    2: "The occurrence of roundoff error is detected and prevents\n  the tolerance imposed on this cycle "
       "from being achieved.",
    3: "Extremely bad integrand behavior occurs at some points of\n  this cycle.",
    4: "The integral over this cycle does not converge (to within the required accuracy) due to roundoff "
       "in the extrapolation procedure invoked on this cycle.  It is assumed that the result on this "
       "interval is the best which can be obtained.",
    5: "The integral over this cycle is probably divergent or slowly convergent.",
}
