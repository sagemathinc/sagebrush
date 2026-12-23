"""fill_between's polygons. Imported when fill_between or fill_betweenx is first called."""

import math

from matplotlib.pyplot import _BUFFER_DTYPES


def _fill_between_given(v):
    """v as NumPy reads it: an array as it is, a buffer (array.array, memoryview) or any other sequence (a deque, a
    bytearray) as its items, a single value as it is"""
    import numpy as np
    if isinstance(v, np.ndarray) or isinstance(v, (str, bytes)):
        return v
    # (a buffer keeps its item type, as NumPy reads its buffer: array('B') is uint8, a bytearray uint8)
    code = getattr(v, "typecode", None) or getattr(v, "format", None) or ("B" if isinstance(v, bytearray) else None)
    if code is not None and code.lstrip("@=<>!") in _BUFFER_DTYPES:
        return np.array(list(v.tolist() if hasattr(v, "tolist") else v), dtype=_BUFFER_DTYPES[code.lstrip("@=<>!")])
    if hasattr(v, "tolist") and not isinstance(v, np.generic):
        return v.tolist()
    if np.iterable(v):
        return list(v)
    return v


def _fill_between_sub(a, b, dtype):
    """a - b as NumPy subtracts two items of an array's type: integers wrap around its width, booleans refused"""
    import numpy as np
    k = dtype.kind
    if k == "b":
        raise TypeError("numpy boolean subtract, the `-` operator, is not supported, use the bitwise_xor, the `^` "
                        "operator, or the logical_xor function instead.")
    if k in "iu":
        return _fill_between_wrap(int(a) - int(b), dtype)
    # (a float or complex kind in its own type: float32 rounds, and overflows to inf, as NumPy's float32 does)
    with np.errstate(all="ignore"):
        return dtype.type(a) - dtype.type(b)


def _fill_between_add(a, b, dtype):
    """a + b as NumPy adds two items of an array's type: integers wrap around its width, booleans or'ed"""
    import numpy as np
    k = dtype.kind
    if k == "b":
        return bool(a) or bool(b)
    if k in "iu":
        return _fill_between_wrap(int(a) + int(b), dtype)
    with np.errstate(all="ignore"):
        return dtype.type(a) + dtype.type(b)


def _fill_between_wrap(v, dtype):
    bits = dtype.itemsize * 8
    v %= 1 << bits
    return v - (1 << bits) if dtype.kind == "i" and v >= 1 << (bits - 1) else v


def _fill_between_array(v, name):
    """one of fill_between's x, y1, y2 as a 1-D array of its own type (a single value a 0-d one), matplotlib's
    errors; strings and dates refused (matplotlib's unit conversion, categories and dates, isn't in Sagebrush yet:
    drawn as numbers they would be in the wrong place)"""
    import datetime
    import numpy as np
    a = np.asarray(_fill_between_given(v))
    if a.dtype.kind in "USM" or (a.dtype.kind == "O" and any(isinstance(e, (str, bytes, datetime.date))
                                                               for e in a.reshape(-1).tolist())):
        raise NotImplementedError("fill_between of strings or dates (matplotlib's unit conversion: categories, "
                                  "dates) is not in Sagebrush yet")
    if a.ndim > 1:
        raise ValueError("%r is not 1-dimensional" % name)
    if a.dtype.kind == "O":
        # (as matplotlib's masked_invalid: NumPy's isfinite refuses an object array)
        raise TypeError("ufunc 'isfinite' not supported for the input types, and the inputs could not be safely coerced "
                        "to any supported types according to the casting rule ''safe''")
    return a


def _fill_between_float(a):
    """an array's values as doubles, a complex one's real parts (as matplotlib draws them)"""
    import numpy as np
    return (a.real if a.dtype.kind == "c" else a).astype(float)


def _fill_between_rings(x, y1, y2, where, interpolate, step):
    """The polygons of fill_between(x, y1, y2, where=, interpolate=, step=), each a list of (x, y) vertices, the
    data limits (x min, x max, y min, y max) of the points filled (None when there are none), and those points' x
    and y values (each (x, y1) and (x, y2), for a log axis's limits). Ported from matplotlib 3.11.1
    (FillBetweenPolyCollection._make_verts, _get_data_mask, _validate_shapes, _make_verts_for_region,
    _get_interpolating_points and cbook's contiguous_regions and pts_to_*step), matplotlib License (PSF-based),
    NOTICE.md: a point is left out when any of its values is not finite, as matplotlib's masked_invalid leaves it
    out; the curves' difference and the steps' midpoints in the arrays' own types, as NumPy computes them."""
    import numpy as np
    tn, f1n, f2n = (_fill_between_array(v, k) for v, k in ((x, "x"), (y1, "y1"), (y2, "y2")))
    for name, a in (("y1", f1n), ("y2", f2n)):
        if tn.size > 1 and a.size > 1 and tn.size != a.size:
            raise ValueError("'x' has size %d, but %r has an unequal size of %d" % (tn.size, name, a.size))
    if where is None:
        keep = True
    else:
        keep = np.asarray(_fill_between_given(where), dtype=bool)
        if keep.size != tn.size:
            raise ValueError("where size (%d) does not match 'x' size (%d)" % (keep.size, tn.size))
        if keep.ndim > 1:
            # (as matplotlib's indexing of x by it)
            raise IndexError("too many indices for array: array is 1-dimensional, but %d were indexed" % keep.ndim)
    # (a curve's value not finite masks its difference too, as matplotlib's: badf; any of the three, the point; a
    # complex value not finite in either part)
    badf = ~np.isfinite(f1n) | ~np.isfinite(f2n)
    bad = ~np.isfinite(tn) | badf
    tn, f1n, f2n, bad, badf = np.broadcast_arrays(np.atleast_1d(tn), f1n, f2n, bad, badf)
    mask = keep & ~bad
    tn, f1n, f2n, badf, mask = (np.asarray(a).reshape(-1) for a in (tn, f1n, f2n, badf, mask))
    t, f1, f2 = (_fill_between_float(a) for a in (tn, f1n, f2n))
    tl, f1l, f2l, badl, maskl = t.tolist(), f1.tolist(), f2.tolist(), badf.tolist(), mask.tolist()
    kept = [i for i, m in enumerate(maskl) if m]
    data_bbox, points = None, ([], [])
    if kept:
        xsk = [tl[i] for i in kept]
        ysk = [f1l[i] for i in kept] + [f2l[i] for i in kept]
        data_bbox = (min(xsk), max(xsk), min(ysk), max(ysk))
        points = (xsk + xsk, ysk)
    regions, i, n = [], 0, len(maskl)
    while i < n:
        if maskl[i]:
            j = i
            while j < n and maskl[j]:
                j += 1
            regions.append((i, j))
            i = j
        else:
            i += 1
    def root(x0, xp, fp, masked):
        # (np.interp over xp sorted, as matplotlib's _get_diff_root: a masked value (not finite) sorted last, as a
        # masked array's argsort puts it)
        order = sorted(range(len(xp)), key=lambda k: (1, k) if masked[k] else (0, xp[k]))
        return float(np.interp(x0, [xp[k] for k in order], [fp[k] for k in order]))

    def crossing(idx):
        im1 = max(idx - 1, 0)
        ts, f1s = tl[im1:idx + 1], f1l[im1:idx + 1]
        if len(ts) == 2:
            # (a neighbour not finite: the region's own end point, as matplotlib's masked difference)
            if badl[idx]:
                return tl[im1], f1l[im1]
            if badl[im1]:
                return tl[idx], f1l[idx]
        # (a complex curve or x reaching np.interp: matplotlib's TypeError, the curves' difference's type named
        # first; a region's end next to a value not finite never gets there)
        dd = np.result_type(f1n.dtype, f2n.dtype)
        cd = dd if dd.kind == "c" else tn.dtype if tn.dtype.kind == "c" else None
        if cd is not None:
            raise TypeError("Cannot cast array data from dtype('%s') to dtype('float64') according to the rule "
                            "'safe'" % cd)
        # (the difference in the curves' own type, as NumPy subtracts them: an unsigned one wraps around, a boolean
        # one is refused)
        dt = np.result_type(f1n.dtype, f2n.dtype)
        diff = [float(_fill_between_sub(a, b, dt))
                for a, b in zip(f1n[im1:idx + 1].astype(dt).tolist(), f2n[im1:idx + 1].astype(dt).tolist())]
        rt = root(0, diff, ts, badl[im1:idx + 1])
        return rt, root(rt, ts, f1s, [not math.isfinite(v) for v in ts])

    def stepped(ts, a, b):
        m = len(ts)
        if step == "pre":
            xs = [v for k in range(m) for v in ((ts[k],) if k == 0 else (ts[k - 1], ts[k]))]
            ya = [v for k in range(m) for v in ((a[k],) if k == 0 else (a[k], a[k]))]
            yb = [v for k in range(m) for v in ((b[k],) if k == 0 else (b[k], b[k]))]
        elif step == "post":
            xs = [v for k in range(m) for v in ((ts[k],) if k == 0 else (ts[k], ts[k]))]
            ya = [v for k in range(m) for v in ((a[k],) if k == 0 else (a[k - 1], a[k]))]
            yb = [v for k in range(m) for v in ((b[k],) if k == 0 else (b[k - 1], b[k]))]
        elif step == "mid":
            # (the midpoints in x's own type, as NumPy adds them: an unsigned one wraps around, booleans or'ed; a
            # complex sum halved as NumPy multiplies it by 0.5, 0.5 * re - 0 * im, an infinite imaginary part NaN)
            items = tn_r.tolist()
            sums = [_fill_between_add(items[k], items[k + 1], tn_r.dtype) for k in range(m - 1)]
            mids = [0.5 * complex(v).real - 0.0 * complex(v).imag if tn_r.dtype.kind == "c" else float(v) / 2
                    for v in sums]
            xs = [ts[0]] + [v for k in range(m - 1) for v in (mids[k],) * 2] + [ts[-1]]
            ya = [v for k in range(m) for v in (a[k], a[k])]
            yb = [v for k in range(m) for v in (b[k], b[k])]
        else:
            raise KeyError("steps-%s" % step)
        return xs, ya, yb

    rings = []
    for i0, i1 in regions:
        ts, a, b = tl[i0:i1], f1l[i0:i1], f2l[i0:i1]
        tn_r = tn[i0:i1]
        if step is not None:
            ts, a, b = stepped(ts, a, b)
        if interpolate:
            first, last = crossing(i0), crossing(i1)
        else:
            # (down to y2 at both ends, a single y2 too)
            first, last = (ts[0], b[0]), (ts[-1], b[-1])
        rings.append([first] + list(zip(ts, a)) + [last] + list(zip(ts[::-1], b[::-1])))
    return rings, data_bbox, points
