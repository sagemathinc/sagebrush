"""Procedural fits, knot insertion and cubic zeros. Ported from SciPy
1.18.1's scipy/interpolate/_fitpack_impl.py, _fitpack_py.py and
src/dfitpack.c (Dierckx FITPACK, BSD 3-Clause, see NOTICE.md).

_fitpack_impl.py has this notice at its head:

    Copyright 2002 Pearu Peterson all rights reserved,
    Pearu Peterson <pearu@cens.ioc.ee>
    Permission to use, modify, and distribute this software is given under the
    terms of the SciPy (BSD style) license. See LICENSE.txt that came with
    this distribution for specifics.

    NO WARRANTY IS EXPRESSED OR IMPLIED.  USE AT YOUR OWN RISK.
"""
import math
import warnings
import numpy as np
from scipy._bsplines import (BSpline, _back, _basis, _c_double, _c_int, _c_vector, _divide,
                             _knots, _knots_and_coefficients, _parametric)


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
    5: ["No more knots can be added: every site between two knots is a knot\n"
        "already. Probable cause: s is below what the data at repeated sites allow. (fp>s)", ValueError],
    10: ["Error on input data", ValueError],
    'unknown': ["An error occurred", TypeError]
}


def _periodic(x, y, w, k, s, task):
    # fpperi/fpclos, interpolation. The last datum closes the curve.
    # Fold the wraparound weights onto the first coefficients. Store
    # the triangular factor as a band plus its last kk dense columns.
    if np.any(x[:-1] >= x[1:]) or np.any(w[:-1] <= 0) or (task >= 0 and s < 0):
        raise _BadInput(10)
    n = len(x) - 1
    if (s != 0 or task != 0) and not (n == 1 and task == 0):
        raise NotImplementedError("FITPACK per=1 with smoothing or supplied knots")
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
            # (as many knots as a constant has: that constant, by its one datum)
            c = y[:1] * w[0] / w[0]
            return t, np.concatenate((c, c)), 0. * float(np.sum(y[0])), -2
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
        q = d/piv
        r = abs(piv) * math.sqrt(1. + q*q)
    else:
        q = _divide(piv, d)
        r = d * math.sqrt(1. + q*q)
    return _divide(d, r), _divide(piv, r), r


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
    # A singular matrix gives the infinities and NaNs of the C division.
    with np.errstate(all='ignore'):
        return a, z, _back(a, z, n), fp, offsets, q


@np._quiet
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
            if count and not best >= sums[i]:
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
            if not f2-f3 > acc:
                p3, f3 = p2, f2
                p *= .04
                if p <= p1:
                    p = p1*.9 + p2*.1
                continue
            high = f2 < 0.
        if not low:
            if not f1-f2 > acc:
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
            p = _divide(-(p1*p2*h3 + p2*p3*h1 + p3*p1*h2), p1*h1 + p2*h2 + p3*h3)
        else:
            p = _divide(p1*(f1-f3)*f2 - p2*(f2-f3)*f1, (f1-f2)*f3)
        if f2 < 0.:
            p3, f3 = p2, f2
        else:
            p1, f1 = p2, f2


class _BadInput(Exception):
    """FITPACK's ier > 9."""


def _checked_knots(x, t, k):
    # fpchec: ordered knots, and the Schoenberg-Whitney conditions.
    n = len(t) - k - 1
    if n < k + 1 or n > len(x):
        raise _BadInput(10)
    x, t = x.tolist(), t.tolist()
    # (the k knots at each end are equal here)
    if any(t[i] <= t[i-1] for i in range(k+1, n+1)):
        raise _BadInput(30)
    if x[0] < t[k] or x[-1] > t[n]:
        raise _BadInput(40)
    if x[0] >= t[k+1] or x[-1] <= t[n-1]:
        raise _BadInput(50)
    i = 0
    for j in range(1, n-1):
        i += 1
        while i < len(x) - 1 and x[i] <= t[j]:
            i += 1
        if i >= len(x) - 1 or x[i] >= t[j+k+1]:
            raise _BadInput(50)


def _fit(x, y, w, xb, xe, k, task, s, interior, nest, parametric):
    m = len(x)
    if xb > x[0] or xe < x[-1] or np.any(x[:-1] > x[1:]) or (task >= 0 and s < 0):
        raise _BadInput(10)
    if task == 1:
        raise NotImplementedError("FITPACK task=1 continuation")
    if task == 0 and s == 0.:
        t = _knots(x, k, xb, xe)
    else:
        inner = interior if task == -1 else np.empty(0)
        t = np.concatenate((np.full(k+1, xb), inner, np.full(k+1, xe)))
        if task == -1:
            _checked_knots(x, t, k)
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
            estimate = 2*number
            if old-fp > acc:
                estimate = number*(fp-s)/(old-fp)
                # (C's int conversion of a NaN or an infinity)
                estimate = -2**31 if estimate != estimate else int(min(estimate, 2**31-1))
            number = min(2*number, max(estimate, number//2, 1))
        else:
            number = 1
        old = fp
        errors = _residuals(c, offsets, q, y, w)
        t = _add_knots(x, t, k, counts, errors, offsets, number, nest)


# From this many points on a fit is the kernel's (engine/algo-interpolate-scipy-splines), which agrees with these loops to
# rounding and is much faster; below, loading it would cost more than it saves.
_MANY = 100


def _best_fit(x, y, w, xb, xe, k, task, s, interior, nest, parametric, per):
    """A fit by the loops above, or by the kernel where they are slow or don't reach."""
    finite = all(np.isfinite(v).all() for v in (x, y, w, xb, xe, interior) if v is not None)
    # (two points of a closed curve are one: its constant needs no smoothing)
    beyond = per and (s != 0 or task != 0) and task != 1 and not (len(x) == 2 and task == 0)
    fit = None
    if not beyond and (task == 1 or not finite or len(x) < _MANY):
        try:
            fit = _periodic(x, y, w, k, s, task) if per else _fit(x, y, w, xb, xe, k, task, s, interior, nest, parametric)
            if not finite or np.isfinite(fit[1]).all():
                return fit
        except NotImplementedError:
            if task == 1 or not finite:
                raise
    if per:
        if np.any(x[:-1] >= x[1:]) or np.any(w[:-1] <= 0) or task >= 0 and s < 0:
            raise _BadInput(10)
    else:
        if xb > x[0] or xe < x[-1] or np.any(x[:-1] > x[1:]) or task >= 0 and s < 0:
            raise _BadInput(10)
        if task == -1:
            _checked_knots(x, np.concatenate((np.full(k+1, xb), interior, np.full(k+1, xe))), k)
    try:
        from _packs import interpolate_scipy_splines as kernels
        return kernels.fit(x, y, w, xb, xe, k, s, interior if task == -1 else None, nest, parametric, per)[:4]
    except ValueError as e:
        if per and task == -1 and getattr(e, 'code', 0) in (-19, -20):
            raise _BadInput(10) from None
        if beyond or len(x) < _MANY:
            raise
    except (ImportError, MemoryError, RuntimeError):
        if fit is not None:  # (not finite, as SciPy's: without the kernel it is what there is)
            return fit
        if beyond or len(x) < _MANY:
            raise
    return _periodic(x, y, w, k, s, task) if per else _fit(x, y, w, xb, xe, k, task, s, interior, nest, parametric)


def _bad_input(ier, value, full_output):
    # With full_output, SciPy returns uninitialised memory for the arrays
    # of splrep and for fp. They are NaN here.
    message, error = _iermess.get(ier, _iermess['unknown'])
    if full_output:
        return value, math.nan, ier, message
    raise error(message)


def _result(value, fp, ier, k, n, m, s, quiet, full_output):
    message = _iermess[ier][0]
    if ier <= 0 and not quiet:
        warnings.warn(RuntimeWarning(message + f"\tk={k} n={n} m={m} fp={fp} s={s}"), stacklevel=3)
    if ier > 0 and not full_output:
        warnings.warn(RuntimeWarning(message), stacklevel=3)
    return (value, fp, ier, message) if full_output else value


def splrep(x, y, w=None, xb=None, xe=None, k=3, task=0, s=None, t=None,
           full_output=0, per=0, quiet=1):
    task <= 0  # (SciPy looks at its cache here)
    x, y = np.atleast_1d(x), np.atleast_1d(y)
    m = len(x)
    if w is None:
        w = np.ones(m)
        if s is None:
            s = 0.0
    else:
        w = np.atleast_1d(w)
        if s is None:
            s = m - np.sqrt(2*m)
    if len(w) != m:
        raise TypeError(f'len(w)={len(w)} is not equal to m={m}')
    if len(y) != m:
        raise TypeError('Lengths of the first three arguments (x,y,w) must be equal')
    if not 1 <= k <= 5:
        raise TypeError(f'Given degree of the spline (k={k}) is not supported. (1<=k<=5)')
    if m <= k:
        raise TypeError('m > k must hold')
    if xb is None:
        xb = x[0]
    if xe is None:
        xe = x[-1]
    if not -1 <= task <= 1:
        raise TypeError('task must be -1, 0 or 1')
    if t is not None:
        task = -1
    degree = k
    if task == -1:
        if t is None:
            raise TypeError('Knots must be given for task=-1')
        nest = len(t) + 2*_c_int(k) + 2
        interior = np.empty(len(t))
        interior[:] = t
    else:
        nest = max(m + 2*k if per else m + k + 1, 2*k + 3)
        interior = None
    task = _c_int(task)
    if not per:
        xb, xe = _c_double(xb), _c_double(xe)
    k, weight = _c_int(k), _c_double(s)
    x, y, w = _c_vector(x), _c_vector(y), _c_vector(w)
    try:
        t, c, fp, ier = _best_fit(x, y[:, None], w, xb, xe, k, task, weight, interior, nest, False, bool(per))
    except _BadInput as e:
        return _bad_input(e.args[0], (np.full(nest, np.nan), np.full(nest, np.nan), degree), full_output)
    tck = t, np.concatenate((c[:, 0], np.zeros(k+1))), degree
    return _result(tck, fp, ier, degree, nest, m, s, quiet, full_output)


def splprep(x, w=None, u=None, ub=None, ue=None, k=3, task=0, s=None, t=None,
            full_output=0, nest=None, per=0, quiet=1):
    task <= 0  # (SciPy looks at its cache here)
    x = np.atleast_1d(x)
    dim, m = x.shape
    if per:
        # (as SciPy does, in the caller's array)
        for i in range(dim):
            if x[i, 0] != x[i, -1]:
                if not quiet:
                    warnings.warn(RuntimeWarning(f'Setting x[{i}][{m}]=x[{i}][0]'), stacklevel=2)
                x[i, -1] = x[i, 0]
    if not 0 < dim < 11:
        raise TypeError('0 < idim < 11 must hold')
    w = np.ones(m) if w is None else np.atleast_1d(w)
    given = u is not None
    if given:
        ub = u[0] if ub is None else ub
        ue = u[-1] if ue is None else ue
    if not 1 <= k <= 5:
        raise TypeError(f'1 <= k= {k} <=5 must hold')
    if not -1 <= task <= 1:
        raise TypeError('task must be -1, 0 or 1')
    if len(w) != m or (given and len(u) != m):
        raise TypeError('Mismatch of input dimensions')
    if s is None:
        s = m - np.sqrt(2*m)
    if t is None and task == -1:
        raise TypeError('Knots must be given for task=-1')
    t = np.empty(0) if t is None else np.atleast_1d(t)
    if task == -1 and len(t) < 2*k + 2:
        raise TypeError('There must be at least 2*k+2 knots for task=-1')
    if m <= k:
        raise TypeError('m > k must hold')
    if nest is None:
        nest = m + 2*k
    if (task >= 0 and s == 0) or nest < 0:
        nest = m + 2*k if per else m + k + 1
    nest = max(nest, 2*k + 3)
    if not given:
        u, ub, ue = np.empty(0), 0., 1.
    ub, ue, degree = _c_double(ub), _c_double(ue), k
    k, task, weight, nest, per = _c_int(k), _c_int(task), _c_double(s), _c_int(nest), _c_int(per)
    u, x, w, t = _c_vector(u), _c_vector(x.T.ravel()).reshape((m, dim)), _c_vector(w), _c_vector(t)
    try:
        if not given:
            dist = np.zeros(m-1)
            for delta in np.diff(x.T, axis=1):
                dist = dist + delta*delta
            u = np.concatenate((np.zeros(1), np.cumsum(np.sqrt(dist))))
            if u[-1] <= 0:
                raise _BadInput(10)
            u = u / u[-1]
            u[0], u[-1] = 0., 1.
        if np.any(u[:-1] >= u[1:]) or np.any((w[:-1] if per else w) <= 0):
            raise _BadInput(10)
        if task == -1 and len(t) > nest:
            raise _BadInput(10)
        t, c, fp, ier = _best_fit(u, x, w, ub, ue, k, task, weight, t[k+1:-k-1], nest, True, bool(per))
    except _BadInput as e:
        return _bad_input(e.args[0], ([np.empty(0), [np.empty(0) for _ in range(dim)], degree], u), full_output)
    return _result(([t, list(c.T), degree], u), fp, ier, degree, len(t), m, s, quiet, full_output)


def insert(x, tck, m=1, per=0):
    if isinstance(tck, BSpline):
        t, c, k = tck.tck
        t, c, k = insert(x, (t, np.moveaxis(c, 0, -1), k), m, per)
        return BSpline(t, np.moveaxis(np.asarray(c), -1, 0), k)
    t, c, k = tck
    if _parametric(c):
        parts = [insert(x, (t, col, k), m) for col in c]
        return parts[-1][0], [p[1] for p in parts], parts[-1][2]
    degree = k
    per, k, x, m = _c_int(per), _c_int(k), _c_double(x), _c_int(m)
    t, c = _c_vector(t), _c_vector(c)
    if m < 1:
        raise ValueError("m must be >= 1")
    if k < 0 or len(t) < 2*k + 2:
        raise ValueError("Invalid input data")
    if len(c) < len(t):
        c = np.concatenate((c, np.zeros(len(t) - len(c))))
    for _ in range(m):
        n = len(t)
        last = n-k-1
        if x < t[k] or x > t[last]:
            raise ValueError("Invalid input data")
        # A search backwards at the right boundary; a NaN stays in the first interval.
        if x == t[last]:
            j = int(np.searchsorted(t[:last], x, side='left'))
        else:
            j = k+1 if x != x else int(np.searchsorted(t, x, side='right'))
        if j <= k or t[j-1] >= t[j] or per and n-2*k <= j <= 2*k:
            raise ValueError("Invalid input data")
        tt = np.concatenate((t[:j], np.array([x]), t[j:]))
        cc = np.zeros(len(tt))
        cc[:j-k] = c[:j-k]
        cc[j:last+1] = c[j-1:last]
        for i in range(j-1, j-k-1, -1):
            f = (x - tt[i]) / (tt[i+k+1] - tt[i])
            cc[i] = f*c[i] + (1.-f)*c[i-1]
        if per:
            span = len(tt)-2*k-1
            period = tt[-k-1] - tt[k]
            if j+1 > span:
                cc[:k] = cc[span:span+k].copy()
                tt[:k] = tt[span:span+k] - period
            elif j <= 2*k:
                cc[span:span+k] = cc[:k].copy()
                tt[len(tt)-k:] = tt[k+1:2*k+1] + period
        t, c = tt, cc
    return t, c, degree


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
    t, c, k = tck
    if k != 3:
        raise ValueError("sproot works only for cubic (k=3) splines")
    if _parametric(c):
        return [sproot((t, col, k), mest) for col in c]
    if len(t) < 8:
        raise TypeError(f"The number of knots {len(t)}>=8")
    mest = _c_int(mest)
    t, c = _knots_and_coefficients(t, c, 3, "c array is too small")
    if mest < 0:
        mest = 3 * (len(t) - 7)
    if np.any(t[:3] > t[1:4]) or np.any(t[-3:] < t[-4:-1]) or np.any(t[3:-4] >= t[4:-3]):
        raise TypeError("Invalid input data. t1<=..<=t4<t5<..<tn-3<=..<=tn must hold.")
    zeros, sure = _sproot(t.tolist(), c.tolist()) if len(t) < _MANY else (None, False)
    if not sure and np.isfinite(t).all() and np.isfinite(c).all():
        # FITPACK's loop can lose a zero at or near a knot, or give it twice: where the kernel, which decides by the signs at
        # the knots, finds others, these are the answer.  (Asked only in doubt: loading it takes longer than a small spline.)
        try:
            from _packs import interpolate_scipy_splines as kernels
            found = kernels.zeros(t, c)
        except (ImportError, MemoryError, RuntimeError):
            found = None
        if found is not None and (zeros is None or len(zeros) != len(found) or _apart(t, zeros, found)):
            zeros = found
    if zeros is None:
        zeros, _ = _sproot(t.tolist(), c.tolist())
    if len(zeros) > mest:
        warnings.warn(RuntimeWarning("The number of zeros exceeds mest"), stacklevel=2)
    return zeros[:mest]


def _apart(t, zeros, found):
    """Whether two lists of zeros differ by more than rounding, measured in the knots' distance there."""
    i = np.clip(np.searchsorted(t, found, side='right'), 4, len(t) - 4)
    return bool(np.any(np.abs(zeros - found) > 1e-9 * (t[i] - t[i-1]) + 4 * np.spacing(np.abs(found))))


def _changes(a3, a2, a1, a0, b0, small):
    """How many zeros a cubic has in (0, 1), by the signs at the ends and the extrema; None if one is too near 0 to say."""
    values, disc = [a0], a2*a2 - 3.*a3*a1
    if disc > 0.:
        q = -(a2 + math.copysign(math.sqrt(disc), a2))
        for r in sorted(n/d for n, d in ((q, 3.*a3), (a1, q)) if d != 0. and 0. < n/d < 1.):
            values.append(((a3*r+a2)*r+a1)*r+a0)
    values.append(b0)
    if not min(map(abs, values)) > small:
        return None
    return sum((u < 0.) != (v < 0.) for u, v in zip(values, values[1:]))


def _sproot(t, c):
    """FITPACK's zeros, and whether their number is sure to be right."""
    zeros = []
    sure, small = True, 1e-6*max(map(abs, c[:len(t)-4]))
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
            before = len(zeros)
            if (a0*b0 <= 0. or
                    (a0 >= 0. and ((not z1 and (z3 or (z2 and not z4))) or (not z2 and z3 and z4))) or
                    (a0 < 0. and ((z1 and (not z3 or (not z2 and z4))) or (z2 and not z3 and not z4)))):
                for r in _fpcuro(a3, a2, a1, a0):
                    if not (r < 0. or r > 1.):
                        zeros.append(t[j-1] + h1*r)
            sure = sure and _changes(a3, a2, a1, a0, b0, small) == len(zeros) - before
        a0, ah, z1 = b0, bh, bh >= 0. if j == 3 else z3
    # An insertion sort, which a NaN stops, then equal neighbours dropped.
    for i in range(1, len(zeros)):
        while i > 0 and not zeros[i] >= zeros[i-1]:
            zeros[i-1:i+1] = zeros[i], zeros[i-1]
            i -= 1
    kept = zeros[:1]
    for z in zeros[1:]:
        if z != kept[-1]:
            kept.append(z)
    return np.asarray(kept, dtype=float), sure and len(kept) == len(zeros)
