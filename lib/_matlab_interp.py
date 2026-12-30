"""Piecewise linear interpolation (interp1's 'linear') and evaluation of piecewise polynomials (ppval, and the values
of spline, pchip and makima): lib/_matlab_poly.py and lib/_matlab_numeric.py call it.

Written from public sources, MathWorks' pages (www.mathworks.com/help/matlab/ref/): double.interp1 (distinct sample
points, at least two; NaN outside, 'extrap' or a constant; real and imaginary parts apart), ppval, mkpp and unmkpp (the
polynomial of a piece in x - breaks(i), highest power first, lower degrees padded with zeros).

What the pages leave open is Sagebrush's own rule, said where it is applied: the order of steps, NaN and Inf among the
samples, infinite sample points, breaks and queries (limits), repeated breaks (pieces never used), and the piece a break
belongs to: the one that starts there, where the local coordinate is 0 and nothing is rounded.  A NaN query gives NaN,
also where a constant is given for outside.

The rules are written on single numbers, linear and ppval; linear_values and ppval_values give the same bits on numpy
arrays, taking the few numbers that need more than the plain steps from the former.
"""

import math

import numpy as np

_NAN = float('nan')
_INF = float('inf')
_SMALLEST_NORMAL = 2.0 ** -1022


# ---------------------------------------------------------------- helpers

def _is_finite(value):
    return value - value == 0.0


def _real(value, what):
    if isinstance(value, (complex, str)):
        raise ValueError(what + ' must be real numbers')
    return float(value)


def _split(values):
    """(real parts, imaginary parts or None when no value is complex)."""
    has_complex = False
    for value in values:
        if isinstance(value, complex):
            has_complex = True
            break
    if not has_complex:
        return [float(value) for value in values], None
    numbers = [complex(value) for value in values]
    return [z.real for z in numbers], [z.imag for z in numbers]


def _last_at_most(points, q):
    """Largest i with points[i] <= q, or -1; points increase strictly."""
    low = 0
    high = len(points)
    while low < high:
        middle = (low + high) // 2
        if points[middle] <= q:
            low = middle + 1
        else:
            high = middle
    return low - 1


# ---------------------------------------------------- the line through two points

def _difference(p, q):
    """p - q as (m, e), meaning m * 2**e, also where p - q overflows."""
    d = p - q
    if _is_finite(d):
        return math.frexp(d)
    m, e = math.frexp(p / 2 - q / 2)
    return m, e + 1


def _times_power_of_two(m, e):
    try:
        return math.ldexp(m, e)
    except OverflowError:
        return _INF if m > 0 else -_INF


def _line_scaled(a, b, xa, xb, q):
    """_line with the exponents kept apart, so that no step overflows or
    underflows unless the result does."""
    m1, e1 = _difference(b, a)
    m2, e2 = _difference(q, xa)
    m3, e3 = _difference(xb, xa)
    m = m1 * (m2 / m3)
    e = e1 + e2 - e3
    result = a + _times_power_of_two(m, e)
    if _is_finite(result):
        return result
    # The product alone can be too large while the sum is not.
    return 4 * (a / 4 + _times_power_of_two(m, e - 2))


def _line(a, b, xa, xb, q):
    """a + (b - a) * ((q - xa) / (xb - xa)) for finite arguments.

    For fixed a, b, xa, xb every step is monotone in q, so the rounded
    result is too (IEEE 754 rounding is monotone).
    """
    if a == b:
        return a
    rise = b - a
    ratio = (q - xa) / (xb - xa)
    result = a + rise * ratio
    if (not _is_finite(result) or not _is_finite(xb - xa)
            or (abs(ratio) < _SMALLEST_NORMAL and abs(rise) > 1)):
        return _line_scaled(a, b, xa, xb, q)
    return result


def _between(v0, v1, x0, x1, q):
    """Value at x0 < q < x1.

    Our own order of steps: start from the sample value of smaller
    magnitude, then clamp to the two sample values.  With u = 2**-53, a the
    value started from, b the other and t the ratio, six roundings give an
    error of about 6 u (|a| + t |b - a|).  If the samples have the same sign,
    that is 6 u times the result itself, because nothing cancels.  The start
    is fixed for the whole interval, so the result is monotone in q;
    clamping keeps that and makes it join the exact sample values.

    If one sample point is infinite, the value is the limit as that point
    moves away: the value at the finite one.  Between -Inf and Inf only
    equal samples determine a value; otherwise NaN.
    """
    if not (_is_finite(x0) and _is_finite(x1)):
        if _is_finite(x0):
            return v0
        if _is_finite(x1):
            return v1
        return v0 if v0 == v1 else _NAN
    if not (_is_finite(v0) and _is_finite(v1)):
        # The average (1-t)*v0 + t*v1 with both weights positive.
        return v0 + v1
    if abs(v0) <= abs(v1):
        result = _line(v0, v1, x0, x1, q)
    else:
        result = _line(v1, v0, x1, x0, q)
    low = min(v0, v1)
    high = max(v0, v1)
    if result < low:
        return low
    if result > high:
        return high
    return result


def _beyond(v_end, v_next, x_end, x_next, q):
    """Value outside the samples, on the line through the end sample and its
    neighbour.  Starting from the end sample makes it join that value.  At an
    infinite q this is the limit of that line; a neighbour at infinity makes
    the line flat."""
    if not _is_finite(x_next):
        return v_end
    if not (_is_finite(v_end) and _is_finite(v_next)):
        # (1+s)*v_end - s*v_next with s > 0.
        return v_end - v_next
    if not _is_finite(q):
        if v_end == v_next:
            return v_end
        return _INF if v_end > v_next else -_INF
    return _line(v_end, v_next, x_end, x_next, q)


# ---------------------------------------------------------------- linear

def linear(x, columns, xq, outside):
    """Piecewise linear interpolation, method "linear" of the interp1 page.

    x        sample points: real, distinct, at least two, any order; -Inf
             and Inf may be among them, NaN may not
    columns  list of value columns, each as long as x, real or complex
    xq       real query points
    outside  None: NaN outside the range of x; 'extrap': the first or last
             line continued; a real number: that number

    Returns one list per column, each as long as xq.  A column holding a
    complex number gives complex results, with real and imaginary parts
    interpolated separately, as the page says.  Raises ValueError for input
    the page excludes.
    """
    extrapolate = False
    fill = _NAN
    if isinstance(outside, str):
        if outside != 'extrap':
            raise ValueError("outside the range, give 'extrap' or a number")
        extrapolate = True
    elif outside is not None:
        fill = _real(outside, 'the value used outside the range')

    points = [_real(value, 'sample points') for value in x]
    n = len(points)
    if n < 2:
        raise ValueError('linear interpolation needs at least two sample points')
    increasing = True
    for i in range(n):
        if points[i] != points[i]:
            raise ValueError('sample points must not be NaN')
        if i > 0 and not points[i - 1] < points[i]:
            increasing = False
    order = None
    if not increasing:
        order = sorted(range(n), key=lambda i: points[i])
        points = [points[i] for i in order]
        for i in range(1, n):
            if points[i - 1] == points[i]:
                raise ValueError('sample points must be distinct, but '
                                 + repr(points[i]) + ' occurs more than once')

    # Find each query's place once, for all columns:
    # (kind, i) with kind 'at' sample i, 'in' interval i, or as named.
    queries = [_real(value, 'query points') for value in xq]
    places = []
    for q in queries:
        if q != q:
            places.append(('nan', 0))
        elif q < points[0] or q > points[n - 1]:
            if not extrapolate:
                places.append(('fill', 0))
            else:
                places.append(('left' if q < points[0] else 'right', 0))
        else:
            i = _last_at_most(points, q)
            places.append(('at' if points[i] == q else 'in', i))

    def evaluate(values):
        if order is not None:
            values = [values[i] for i in order]
        result = []
        for k in range(len(queries)):
            kind, i = places[k]
            if kind == 'in':
                value = _between(values[i], values[i + 1],
                                 points[i], points[i + 1], queries[k])
            elif kind == 'at':
                value = values[i]
            elif kind == 'left':
                value = _beyond(values[0], values[1],
                                points[0], points[1], queries[k])
            elif kind == 'right':
                value = _beyond(values[n - 1], values[n - 2],
                                points[n - 1], points[n - 2], queries[k])
            elif kind == 'fill':
                value = fill
            else:
                value = _NAN
            result.append(value)
        return result

    results = []
    for column in columns:
        if len(column) != n:
            raise ValueError('each column needs one value per sample point: '
                             + str(n) + ' expected, ' + str(len(column)) + ' given')
        real, imag = _split(column)
        real = evaluate(real)
        if imag is None:
            results.append(real)
            continue
        imag = evaluate(imag)
        joined = []
        for k in range(len(queries)):
            # Real fill values and NaN for a NaN query have imaginary part 0.
            plain = places[k][0] in ('fill', 'nan')
            joined.append(complex(real[k], 0.0 if plain else imag[k]))
        results.append(joined)
    return results


# ---------------------------------------------------------------- ppval

def _count(value, what, least):
    if isinstance(value, (complex, str)) or value != value or value < least \
            or value == _INF or value != int(value):
        raise ValueError(what + ' must be a whole number, at least ' + str(least))
    return int(value)


def _horner(row, x, start):
    """row[0]*(x-start)**(k-1) + ... + row[k-1], the polynomial on the mkpp
    page, by Horner's rule.  Leading zeros are skipped (lower degrees are
    padded with them)."""
    last = len(row) - 1
    i = 0
    while i < last and row[i] == 0:
        i += 1
    value = row[i]
    h = x - start
    if _is_finite(h):
        for j in range(i + 1, last + 1):
            value = value * h + row[j]
    else:
        # x - start itself is too large: carry the factor 2 in the value.
        half = x / 2 - start / 2
        for j in range(i + 1, last + 1):
            value = (2 * value) * half + row[j]
    return value


def _limit(row, positive):
    """Limit of the polynomial as x goes to Inf (or to -Inf)."""
    last = len(row) - 1
    infinite = 0.0
    leading = None
    for i in range(last + 1):
        c = row[i]
        if not positive and (last - i) % 2 == 1:
            c = -c          # an odd power of a negative number
        if not _is_finite(c):
            infinite += c   # such terms decide the value at every finite x
        elif leading is None and c != 0 and i < last:
            leading = c
    if infinite != 0:       # also when it is NaN
        return infinite
    if leading is None:
        return row[last]
    return _INF if leading > 0 else -_INF


def _piece_value(row, x, start):
    if start == -_INF:
        return _NAN         # x - start means nothing
    if _is_finite(x):
        return _horner(row, x, start)
    return _limit(row, x > 0)


def ppval(breaks, coefs, order, dims, xq):
    """Evaluate a piecewise polynomial (pages ppval, mkpp, unmkpp).

    breaks  L+1 increasing numbers; a repeated break makes an empty piece,
            which is never used; the ends may be -Inf and Inf
    coefs   L*prod(dims) rows of `order` coefficients, highest power first,
            in powers of x - breaks[i]; the prod(dims) rows of the first
            piece come first, then those of the second, and so on
    dims    a whole number or a list of them; 0 or an empty list means no
            components, so no rows and an empty list per query
    xq      real query points

    Returns for each query point the list of its prod(dims) values, in
    MATLAB's column order.  Piece i holds breaks[i] <= x < breaks[i+1]; the
    first and last pieces are also used outside, so the last break belongs
    to the last piece.  An infinite query gives the limit of that piece, NaN
    gives NaN, and so does a piece starting at -Inf.  If any coefficient is
    complex, all results are, real and imaginary parts taken separately.
    """
    starts = [_real(value, 'breaks') for value in breaks]
    pieces = len(starts) - 1
    if pieces < 1:
        raise ValueError('a piecewise polynomial needs at least two breaks')
    for i in range(pieces):
        if not starts[i] <= starts[i + 1]:
            raise ValueError('breaks must be in increasing order')
    used = [i for i in range(pieces) if starts[i] < starts[i + 1]]
    if len(used) == 0:
        raise ValueError('a piecewise polynomial needs two different breaks')
    starts = [starts[i] for i in used]      # these increase strictly

    order = _count(order, 'the order', 1)
    if not isinstance(dims, (list, tuple)):
        dims = [dims]
    size = 1 if len(dims) > 0 else 0
    for d in dims:
        size *= _count(d, 'each dimension', 0)
    if len(coefs) != pieces * size:
        raise ValueError('expected ' + str(pieces * size)
                         + ' rows of coefficients, one per piece and component, not '
                         + str(len(coefs)))
    real_rows = []
    imag_rows = []
    has_complex = False
    for row in coefs:
        if len(row) != order:
            raise ValueError('each row must have ' + str(order) + ' coefficients')
        real, imag = _split(row)
        real_rows.append(real)
        imag_rows.append(imag)
        if imag is not None:
            has_complex = True

    results = []
    for value in xq:
        x = _real(value, 'query points')
        if x != x:
            results.append([complex(_NAN, 0.0) if has_complex else _NAN
                            for _ in range(size)])
            continue
        i = max(_last_at_most(starts, x), 0)
        start = starts[i]
        first_row = used[i] * size
        values = []
        for j in range(first_row, first_row + size):
            y = _piece_value(real_rows[j], x, start)
            if has_complex:
                imag = imag_rows[j]
                y = complex(y, 0.0 if imag is None else _piece_value(imag, x, start))
            values.append(y)
        results.append(values)
    return results


# ---------------------------------------------------------------- the same on arrays

def _finite(a):
    return np.abs(a) < _INF


def linear_values(points, columns, queries, extrapolate, fill):
    """linear for numpy arrays: points increasing (distinct, without NaN), columns a real matrix with a column per
    set of samples, queries a real vector; the outside is extrapolated, or fill.  A row per query."""
    n = len(points)
    out = np.empty((len(queries), columns.shape[1]))
    if out.size == 0:
        return out
    left, right = queries < points[0], queries > points[-1]
    k = np.minimum(np.maximum(np.searchsorted(points, queries, side='right') - 1, 0), n - 2)
    x0, x1 = points[k], points[k + 1]
    at0, at1 = queries == x0, queries == x1
    plain = _finite(x0) & _finite(x1) & _finite(queries) & _finite(x1 - x0)
    beyond = left | right
    nan = queries != queries
    outside = beyond if not extrapolate else np.zeros(len(queries), dtype=bool)
    skip = outside | nan | at0 | at1
    inside = not (np.any(beyond) or np.any(nan)) and bool(np.all(plain))
    with np.errstate(all='ignore'):
        for j in range(columns.shape[1]):
            v = columns[:, j]
            v0, v1 = v[k], v[k + 1]
            if inside and np.all(_finite(v)):
                # (the usual case: the steps below without what only the other cases need)
                first = np.abs(v0) <= np.abs(v1)
                a, b = np.where(first, v0, v1), np.where(first, v1, v0)
                rise = b - a
                ratio = (queries - np.where(first, x0, x1)) / np.where(first, x1 - x0, x0 - x1)
                r = a + rise * ratio
                if np.all(_finite(r)) and (np.max(np.abs(rise)) <= 1 or np.min(np.where(skip, 1.0, np.abs(ratio))) >= _SMALLEST_NORMAL):
                    r = np.minimum(np.maximum(r, np.minimum(v0, v1)), np.maximum(v0, v1))
                    out[:, j] = np.where(at0, v0, np.where(at1, v1, r))
                    continue
            # (the line is followed from the end sample outside, from the sample of smaller magnitude inside)
            first = np.where(beyond, left, np.abs(v0) <= np.abs(v1))
            a, b = np.where(first, v0, v1), np.where(first, v1, v0)
            xa, xb = np.where(first, x0, x1), np.where(first, x1, x0)
            rise = b - a
            ratio = (queries - xa) / (xb - xa)
            r = a + rise * ratio
            scaled = ~_finite(r) | ((np.abs(ratio) < _SMALLEST_NORMAL) & (np.abs(rise) > 1))
            r = np.where(beyond, r, np.minimum(np.maximum(r, np.minimum(v0, v1)), np.maximum(v0, v1)))
            r = np.where(a == b, a, r)
            known = _finite(v0) & _finite(v1)
            r = np.where(known, r, np.where(beyond, a - b, v0 + v1))
            for i in np.flatnonzero(~skip & (~plain | (known & scaled & (a != b)))):
                q, y0, y1, p0, p1 = (float(t[i]) for t in (queries, v0, v1, x0, x1))
                r[i] = _beyond(y0, y1, p0, p1, q) if left[i] else _beyond(y1, y0, p1, p0, q) if right[i] else \
                    _between(y0, y1, p0, p1, q)
            r = np.where(at0, v0, np.where(at1, v1, r))
            out[:, j] = np.where(nan, _NAN, np.where(outside, fill, r))
    return out


def ppval_values(breaks, coefs, size, x):
    """ppval for numpy arrays: a row of coefs per piece and component, size components, x a real vector.  A row per
    component, a column per query."""
    if len(breaks) < 2:
        raise ValueError('a piecewise polynomial needs at least two breaks')
    if not np.all(breaks[:-1] <= breaks[1:]):
        raise ValueError('breaks must be in increasing order')
    used = np.flatnonzero(breaks[:-1] < breaks[1:])
    if len(used) == 0:
        raise ValueError('a piecewise polynomial needs two different breaks')
    if coefs.dtype.kind == 'c':
        out = np.empty((size, len(x)), dtype=np.complex128)
        out.real = ppval_values(breaks, coefs.real, size, x)
        out.imag = ppval_values(breaks, coefs.imag, size, x)
        out.imag[:, x != x] = 0.0
        return out
    starts = breaks[:-1][used]
    place = np.maximum(np.searchsorted(starts, x, side='right') - 1, 0)
    piece, start = used[place], starts[place]
    out = np.empty((size, len(x)))
    nan = x != x
    padded = bool(np.any(coefs[:, :1] == 0))
    with np.errstate(all='ignore'):
        h = x - start
        apart = np.flatnonzero(~_finite(h) & ~nan)
        for c in range(size):
            rows = coefs[piece * size + c]
            y = rows[:, 0].copy()
            begun = y != 0
            for j in range(1, coefs.shape[1]):
                if padded:
                    y = np.where(begun, y * h + rows[:, j], rows[:, j])
                    begun = begun | (rows[:, j] != 0)
                else:
                    y = y * h + rows[:, j]
            for i in apart:
                y[i] = _piece_value([float(t) for t in rows[i]], float(x[i]), float(start[i]))
            y[nan] = _NAN
            out[c] = y
    return out
