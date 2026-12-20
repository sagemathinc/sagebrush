"""Procedural fits, knot insertion and cubic zeros. Ported from SciPy
1.18.1's scipy/interpolate/_fitpack_impl.py, _fitpack_py.py and
src/dfitpack.c (Dierckx FITPACK, BSD 3-Clause, see NOTICE.md).
"""
import math
import warnings
import numpy as np
from scipy._bsplines import BSpline, _basis, _knots, _unpack, _back


_iermess = {
    0: ["The spline has a residual sum of squares fp such that "
        "abs(fp-s)/s<=0.001", None],
    -1: ["The spline is an interpolating spline (fp=0)", None],
    -2: ["The spline is weighted least-squares polynomial of degree k.\n"
         "fp gives the upper bound fp0 for the smoothing factor s", None],
    1: ["The required storage space exceeds the available storage space.\n"
        "Probable causes: data (x,y) size is too small or smoothing parameter"
        "\ns is too small (fp>s).", ValueError],
    2: ["A theoretically impossible result when finding a smoothing spline\n"
        "with fp = s. Probable cause: s too small. (abs(fp-s)/s>0.001)",
        ValueError],
    3: ["The maximal number of iterations (20) allowed for finding smoothing\n"
        "spline with fp=s has been reached. Probable cause: s too small.\n"
        "(abs(fp-s)/s>0.001)", ValueError],
    10: ["Error on input data", ValueError],
    'unknown': ["An error occurred", TypeError]
}


def _periodic(x, y, w, k, s, task):
    # fpperi/fpclos, interpolation. The last datum closes the curve.
    # Fold the wraparound weights onto the first coefficients. Store
    # the triangular factor as a band plus its last kk dense columns.
    if s != 0 or task != 0:
        raise NotImplementedError("FITPACK per=1 with smoothing or supplied knots")
    if np.any(np.diff(x) <= 0):
        raise ValueError("Error on input data")
    n = len(x) - 1
    period = x[-1] - x[0]
    t = np.empty(len(x)+2*k)
    t[k:-k] = x
    if k % 2 == 0:
        t[k+1:-k-1] = (x[1:-1] + x[:-2]) * .5
    for j in range(1, k+1):
        t[k+n+j] = t[k+j] + period
        t[k-j] = t[k+n-j] - period
    kk = k - k % 2
    if not kk:
        if n == 1:
            raise NotImplementedError("FITPACK per=1 with two samples")
        return t, np.concatenate((y[:-1], y[:1])), 0., -1
    split = n - kk
    offset, basis = _basis(t, k, x[:-1])
    a = np.zeros((n, kk+1))
    tail = np.zeros((n, kk))
    rhs = np.zeros((n, y.shape[1]))
    fp = 0.
    for i, start in enumerate(offset.tolist()):
        h = np.zeros(kk+1)
        g = np.zeros(kk)
        v = y[i] * w[i]
        first = start if start < split else 0
        for j in range(kk+1):
            col = (start+j) % n
            if col < split:
                h[col-first] = basis[j, i] * w[i]
            else:
                g[col-split] += basis[j, i] * w[i]
        for row in range(first, n):
            in_band = row < split
            idx = 0 if in_band else row-split
            block = a if in_band else tail
            piv = float(h[0] if in_band else g[idx])
            if piv:
                c, sn, block[row, idx] = _fpgivs(float(block[row, idx]), piv)
                v, rhs[row] = c*v - sn*rhs[row], c*rhs[row] + sn*v
                j = 0 if in_band else idx+1
                z = tail[row, j:]
                g[j:], tail[row, j:] = c*g[j:] - sn*z, c*z + sn*g[j:]
                if in_band:
                    z = a[row, 1:]
                    h[1:], a[row, 1:] = c*h[1:] - sn*z, c*z + sn*h[1:]
            if in_band:
                h[:-1] = h[1:].copy()
                h[-1] = 0.
            if start < split and row == start+kk:
                break
        for err in v.tolist():
            fp += err*err
    # fpbacp subtracts the dense columns before back-substituting the band.
    for i in range(n-1, -1, -1):
        for j in range(max(split, i+1), n):
            rhs[i] = rhs[i] - rhs[j]*tail[i, j-split]
        if i >= split:
            rhs[i] = rhs[i] / tail[i, i-split]
    if split:
        rhs[:split] = _back(a, rhs, split)
    return t, np.concatenate((rhs, rhs[:k])), fp, -1


def _fpgivs(d, piv):
    if abs(piv) >= d:
        r = abs(piv) * math.sqrt(1. + (d/piv)*(d/piv))
    else:
        r = d * math.sqrt(1. + (piv/d)*(piv/d))
    return d/r, piv/r, r


def _rotate(a, z, j, h, y, end):
    # fpgivs and fprota. FITPACK always makes the diagonal nonnegative.
    for row in range(j, end):
        piv = float(h[0])
        if piv:
            c, s, a[row, 0] = _fpgivs(float(a[row, 0]), piv)
            y, z[row] = c*y - s*z[row], c*z[row] + s*y
            size = min(len(h)-1, end-row-1)
            if size:
                u, v = h[1:size+1], a[row, 1:size+1]
                h[:size], a[row, 1:size+1] = c*u - s*v, c*v + s*u
        else:
            h[:-1] = h[1:].copy()
        h[-1] = 0.
    return y


def _reduce(t, k, x, y, w):
    n = len(t)-k-1
    a = np.zeros((n, k+1))
    z = np.zeros((n, y.shape[1]))
    offsets, q = _basis(t, k, x)
    fp = 0.
    for i, j in enumerate(offsets.tolist()):
        err = _rotate(a, z, j, q[:, i] * w[i], y[i] * w[i], j+k+1)
        for e in err.tolist():
            fp += e*e
    if np.any(a[:, 0] == 0):
        raise NotImplementedError("FITPACK singular observation matrix")
    return a, z, _back(a, z, n), fp, offsets, q


def _residuals(c, offsets, q, y, w, parametric=False):
    values = np.zeros_like(y)
    for j in range(len(q)):
        values = values + c[offsets+j] * q[j, :, None]
    diff = values - y
    if not parametric:
        diff = w[:, None] * diff
    errors = np.zeros(len(y))
    for col in diff.T:
        errors = errors + col * col
    return errors*w*w if parametric else errors


def _add_knots(x, t, k, counts, errors, offsets, number, nest):
    # fpknot: divide the residual at a knot equally between its two
    # intervals, then split the largest eligible interval at a data site.
    sums = []
    part = 0.
    for i, error in zip(offsets.tolist(), errors.tolist()):
        part += error
        if i > len(sums):
            sums.append(part - .5*error)
            part = .5*error
    sums.append(part)
    for _ in range(number):
        best, index = 0., None
        for i, count in enumerate(counts):
            if count and sums[i] > best:
                best, index = sums[i], i
        if index is None:
            raise NotImplementedError("FITPACK degenerate knot interval")
        m = counts[index]
        half = m//2 + 1
        point = sum(counts[:index]) + index + half
        counts[index:index+1] = [half-1, m-half]
        sums[index:index+1] = [best*(half-1)/m, best*(m-half)/m]
        j = index + k + 1
        t = np.concatenate((t[:j], x[point:point+1], t[j:]))
        if len(t) == len(x)+k+1:
            return _knots(x, k, t[0], t[-1])
        if len(t) == nest:
            break
    return t


def _jumps(t, k):
    # fpdisc: jumps of the kth derivative at the interior knots.
    n = len(t)-k-1
    factor = (n-k) / (t[n] - t[k])
    b = np.empty((n-k-1, k+2))
    for i in range(len(b)):
        l = i+k+1
        h = t[l] - np.concatenate((t[i:l], t[l+1:l+k+2]))
        for j in range(k+2):
            prod = h[j]
            for v in h[j+1:j+k+1]:
                prod = prod*v*factor
            b[i, j] = (t[i+j+k+1] - t[i+j]) / prod
    return b


def _penalized(t, k, y, w, s, a, z, offsets, q, fp0, fp, parametric):
    # fpcurf/fppara part 2. Rotate derivative jumps with weight 1/p
    # into a fresh copy of the triangular factor on each trial.
    n = len(a)
    b = _jumps(t, k)
    p1, f1, p3, f3 = 0., fp0-s, -1., fp-s
    diagonal = 0.
    for v in a[:, 0].tolist():
        diagonal += v
    p = n / diagonal
    low = high = False
    acc = 1.e-3*s
    for iteration in range(20):  # FITPACK maxit
        g, rhs = np.zeros((n, k+2)), z.copy()
        g[:, :-1] = a
        for i in range(len(b)):
            _rotate(g, rhs, i, b[i] * (1./p), np.zeros(z.shape[1]), n)
        c = _back(g, rhs, n)
        fp = 0.
        for error in _residuals(c, offsets, q, y, w, parametric).tolist():
            fp += error
        p2, f2 = p, fp-s
        if abs(f2) < acc:
            return c, fp, 0
        if iteration == 19:
            return c, fp, 3
        if not high:
            if f2-f3 <= acc:
                p3, f3 = p2, f2
                p *= .04
                if p <= p1:
                    p = p1*.9 + p2*.1
                continue
            high = f2 < 0.
        if not low:
            if f1-f2 <= acc:
                p1, f1 = p2, f2
                p /= .04
                if p3 >= 0. and p >= p3:
                    p = p2*.1 + p3*.9
                continue
            low = f2 > 0.
        if f2 >= f1 or f2 <= f3:
            return c, fp, 2
        # fprati, with negative p3 representing infinity.
        if p3 > 0.:
            h1, h2, h3 = f1*(f2-f3), f2*(f3-f1), f3*(f1-f2)
            p = -(p1*p2*h3 + p2*p3*h1 + p3*p1*h2) / (p1*h1 + p2*h2 + p3*h3)
        else:
            p = (p1*(f1-f3)*f2 - p2*(f2-f3)*f1) / ((f1-f2)*f3)
        if f2 < 0.:
            p3, f3 = p2, f2
        else:
            p1, f1 = p2, f2


def _fit(x, y, w, xb, xe, k, task, s, interior, nest, parametric):
    m = len(x)
    if task not in (-1, 0, 1):
        raise TypeError('task must be -1, 0 or 1')
    if task == 1:
        raise NotImplementedError("FITPACK task=1 continuation")
    if task == -1 and interior is None:
        raise TypeError('Knots must be given for task=-1')
    if xb > x[0] or xe < x[-1] or np.any(np.diff(x) < 0) or (s < 0 and task == 0):
        raise ValueError("Invalid inputs." if parametric else "Error on input data")
    if task == 0 and s == 0.:
        t = _knots(x, k, xb, xe)
    else:
        inner = np.asarray(interior, dtype=float) if task == -1 else np.empty(0)
        t = np.concatenate((np.full(k+1, float(xb)), inner, np.full(k+1, float(xe))))
        if len(t) > m+k+1 or np.any(np.diff(t[k:-k]) <= 0):
            raise ValueError("Invalid inputs." if parametric else "Error on input data")
    counts = [m-2]
    number, old = 0, 0.
    acc = .001*s
    while True:
        a, z, c, fp, offsets, q = _reduce(t, k, x, y, w)
        polynomial = len(t) == 2*k+2
        if polynomial:
            fp0 = fp
        if task == -1 or abs(fp-s) < acc or (polynomial and fp < s):
            return t, c, fp, -2 if polynomial else 0
        if fp < s:
            c, fp, ier = _penalized(t, k, y, w, s, a, z, offsets, q, fp0, fp, parametric)
            return t, c, fp, ier
        if len(t) == m+k+1:
            return t, c, fp, -1
        if len(t) == nest:
            return t, c, fp, 1
        if number:
            estimate = int(number*(fp-s)/(old-fp)) if old-fp > acc else 2*number
            number = min(2*number, max(estimate, number//2, 1))
        else:
            number = 1
        old = fp
        errors = _residuals(c, offsets, q, y, w)
        t = _add_knots(x, t, k, counts, errors, offsets, number, nest)


def _result(value, fp, ier, k, n, m, s, quiet, full_output):
    message = _iermess[ier][0]
    if ier <= 0 and not quiet:
        warnings.warn(RuntimeWarning(message + f"\tk={k} n={n} m={m} fp={fp} s={s}"), stacklevel=2)
    if ier > 0 and not full_output:
        warnings.warn(RuntimeWarning(message), stacklevel=2)
    return (value, fp, ier, message) if full_output else value


def splrep(x, y, w=None, xb=None, xe=None, k=3, task=0, s=None, t=None,
           full_output=0, per=0, quiet=1):
    x, y = np.asarray(x, dtype=float), np.asarray(y, dtype=float)
    m = len(x)
    if s is None:
        s = 0. if w is None else m - math.sqrt(2*m)
    w = np.ones(m) if w is None else np.asarray(w, dtype=float)
    if len(w) != m:
        raise TypeError(f'len(w)={len(w)} is not equal to m={m}')
    if len(y) != m:
        raise TypeError("Lengths of the first three arguments (x,y,w) must be equal")
    if not 1 <= k <= 5:
        raise TypeError(f"Given degree of the spline (k={k}) is not supported. (1<=k<=5)")
    if m <= k:
        raise TypeError('m > k must hold')
    if x.ndim != 1 or y.ndim != 1 or w.ndim != 1:
        raise NotImplementedError("splrep with multidimensional inputs")
    if xb is None:
        xb = x[0]
    if xe is None:
        xe = x[-1]
    if t is not None:
        task = -1
    nest = max(m+k+1, 2*k+3) if t is None else len(t)+2*k+2
    if per:
        nest = max(m+2*k, 2*k+3)
        t, c, fp, ier = _periodic(x, y[:, None], w, k, s, task)
    else:
        t, c, fp, ier = _fit(x, y[:, None], w, xb, xe, k, task, s, t, nest, False)
    tck = t, np.concatenate((c[:, 0], np.zeros(k+1))), k
    return _result(tck, fp, ier, k, nest, m, s, quiet, full_output)


def splprep(x, w=None, u=None, ub=None, ue=None, k=3, task=0, s=None, t=None,
            full_output=0, nest=None, per=0, quiet=1):
    x = np.asarray(x, dtype=float)
    dim, m = x.shape
    if not 0 < dim < 11:
        raise TypeError('0 < idim < 11 must hold')
    if not 1 <= k <= 5:
        raise TypeError(f'1 <= k= {k} <=5 must hold')
    w = np.ones(m) if w is None else np.asarray(w, dtype=float)
    if len(w) != m or (u is not None and len(u) != m):
        raise TypeError('Mismatch of input dimensions')
    if m <= k:
        raise TypeError('m > k must hold')
    if s is None:
        s = m - math.sqrt(2*m)
    if per and (s != 0 or task != 0):
        raise NotImplementedError("FITPACK per=1 with smoothing or supplied knots")
    if per:
        for j in range(dim):
            if x[j, 0] != x[j, -1]:
                if not quiet:
                    warnings.warn(RuntimeWarning(f'Setting x[{j}][{m}]=x[{j}][0]'), stacklevel=2)
                x[j, -1] = x[j, 0]
    if u is None:
        dist = np.zeros(m-1)
        for delta in np.diff(x, axis=1):
            dist = dist + delta*delta
        u = np.concatenate((np.zeros(1), np.cumsum(np.sqrt(dist))))
        if u[-1] <= 0:
            raise ValueError("Invalid inputs.")
        u = u / u[-1]
        ub, ue = 0., 1.
    u = np.asarray(u, dtype=float)
    if np.any(np.diff(u) <= 0) or np.any(w <= 0):
        raise ValueError("Invalid inputs.")
    if ub is None:
        ub = u[0]
    if ue is None:
        ue = u[-1]
    if task == -1 and t is not None:
        if len(t) < 2*k+2:
            raise TypeError("There must be at least 2*k+2 knots for task=-1")
        t = t[k+1:-k-1]
    if nest is None:
        nest = m + 2*k
    if nest < 0 or (task >= 0 and s == 0):
        nest = m+k+1
    if per:
        t, c, fp, ier = _periodic(u, x.T, w, k, s, task)
    else:
        t, c, fp, ier = _fit(u, x.T, w, ub, ue, k, task, s, t, max(nest, 2*k+3), True)
    return _result(([t, list(c.T), k], u), fp, ier, k, len(t), m, s, quiet, full_output)


def insert(x, tck, m=1, per=0):
    if isinstance(tck, BSpline):
        t, c, k = tck.tck
        t, c, k = insert(x, (t, np.moveaxis(c, 0, -1), k), m, per)
        return BSpline(t, np.moveaxis(np.asarray(c), -1, 0), k)
    t, c, k = _unpack(tck)
    if c.ndim > 1:
        parts = [insert(x, (t, col, k), m) for col in c]
        return parts[0][0], [p[1] for p in parts], k
    if m < 1:
        raise ValueError("m must be >= 1")
    if x < t[k] or x > t[-k-1]:
        raise ValueError("Invalid input data")
    # fpinst searches backwards at the right boundary.
    for _ in range(m):
        n = len(t)-k-1
        side = 'left' if x == t[n] else 'right'
        j = int(np.searchsorted(t, x, side=side))
        if j <= k or j > n or t[j-1] >= t[j]:
            raise ValueError("Invalid input data")
        tt = np.concatenate((t[:j], np.array([float(x)]), t[j:]))
        cc = np.zeros(len(tt))
        cc[:j-k] = c[:j-k]
        cc[j:n+1] = c[j-1:n]
        for i in range(j-1, j-k-1, -1):
            f = (x - tt[i]) / (tt[i+k+1] - tt[i])
            cc[i] = f*c[i] + (1.-f)*c[i-1]
        if per:
            if len(t)-2*k <= j <= 2*k:
                raise ValueError("Invalid input data")
            span = len(tt)-2*k-1
            period = tt[-k-1] - tt[k]
            if j+1 > span:
                cc[:k] = cc[span:span+k].copy()
                tt[:k] = tt[span:span+k] - period
            elif j <= 2*k:
                cc[span:span+k] = cc[:k].copy()
                tt[-k:] = tt[k+1:2*k+1] + period
        t, c = tt, cc
    return t, c, k


def _fpcuro(a, b, c, d):
    # Dierckx's degree test and one guarded Newton correction.
    third = .1 / .3
    if max(abs(b), abs(c), abs(d)) < abs(a)*1.e4:
        b1, c1, d1 = b/a*third, c/a, d/a
        q = c1*third - b1*b1
        r = b1*b1*b1 + (d1-b1*c1)*.5
        disc = q*q*q + r*r
        if disc > 0.:
            u = math.sqrt(disc)
            v, w = -r+u, -r-u
            roots = [math.copysign(abs(v)**third, v) + math.copysign(abs(w)**third, w) - b1]
        else:
            u = math.sqrt(abs(q))
            if r < 0.:
                u = -u
            angle = math.atan2(math.sqrt(-disc), abs(r))*third
            roots = [-2*u*math.cos(angle) - b1,
                     2*u*math.cos(math.pi/3. - angle) - b1,
                     2*u*math.cos(math.pi/3. + angle) - b1]
    elif max(abs(c), abs(d)) < abs(b)*1.e4:
        disc = c*c - 4.*b*d
        if disc < 0.:
            return []
        u = math.sqrt(disc)
        roots = [(-c+u)/(b+b), (-c-u)/(b+b)]
    elif abs(d) < abs(c)*1.e4:
        roots = [-d/c]
    else:
        return []
    for i, y in enumerate(roots):
        f = ((a*y+b)*y+c)*y+d
        df = (3.*a*y+2.*b)*y+c
        if abs(f) < abs(df)*.1:
            roots[i] = y - f/df
    return roots


def sproot(tck, mest=10):
    if isinstance(tck, BSpline):
        if tck.c.ndim > 1:
            raise ValueError("Calling sproot() with BSpline objects with c.ndim > 1 is not allowed.")
        tck = tck.tck
    if tck[2] != 3:
        raise ValueError("sproot works only for cubic (k=3) splines")
    if len(tck[0]) < 8:
        raise TypeError(f"The number of knots {len(tck[0])}>=8")
    t, c, k = _unpack(tck)
    if c.ndim > 1:
        return [sproot((t, col, k), mest) for col in c]
    if np.any(np.diff(t) < 0) or np.any(np.diff(t[3:-3]) <= 0):
        raise TypeError("Invalid input data. t1<=..<=t4<t5<..<tn-3<=..<=tn must hold.")
    t, c = t.tolist(), c.tolist()
    zeros = []
    # Evaluate s and s' once per knot. Construct the Hermite polynomial
    # in the unit coordinate on the interval just completed.
    for j in range(3, len(t)-3):
        h1, h2 = t[j]-t[j-1], t[j+1]-t[j]
        t1, t2, t3 = t[j]-t[j-2], t[j+1]-t[j-1], t[j+2]-t[j]
        t4, t5 = t[j+1]-t[j-2], t[j+2]-t[j-1]
        c1, c2, c3 = c[j-3:j]
        c4, c5 = (c2-c1)/t4, (c3-c2)/t5
        d4, d5 = (h2*c1+t1*c2)/t4, (t3*c2+h1*c3)/t5
        b0, bh = (h2*d4+h1*d5)/t2, 3.*(h2*c4+h1*c5)/t2
        if j > 3:
            a1, b1 = ah*h1, bh*h1
            a2 = 3.*(b0-a0) - b1 - 2.*a1
            a3 = 2.*(a0-b0) + b1 + a1
            z2, z3, z4 = a2 >= 0., b1 >= 0., 3.*a3+a2 >= 0.
            if (a0*b0 <= 0. or
                    (a0 >= 0. and ((not z1 and (z3 or (z2 and not z4))) or (not z2 and z3 and z4))) or
                    (a0 < 0. and ((z1 and (not z3 or (not z2 and z4))) or (z2 and not z3 and not z4)))):
                for r in _fpcuro(a3, a2, a1, a0):
                    if 0. <= r <= 1.:
                        if len(zeros) >= mest:
                            warnings.warn(RuntimeWarning("The number of zeros exceeds mest"), stacklevel=2)
                            return np.asarray(zeros, dtype=float)
                        zeros.append(t[j-1] + h1*r)
        a0, ah, z1 = b0, bh, bh >= 0.
    return np.asarray(sorted(set(zeros)), dtype=float)
