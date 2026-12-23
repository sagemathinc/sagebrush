"""errorbar's bars and caps. Imported when errorbar is first called."""

import math

from _graphics import Line, Points
from matplotlib import rcParams
from matplotlib.pyplot import Line2D, PT, _ErrorbarLines, _eb_flat, _eb_item, _eb_refuse_units, _eb_shape, _elem_float, _zed


def _eb_errors(err, n, axis):
    """errorbar's xerr or yerr broadcast to (2, n), as NumPy broadcasts it, and checked as matplotlib checks it (the
    errors as given, before broadcasting): (whether an object array, the lower errors, the upper errors), a NumPy
    array's values as NumPy scalars (so its arithmetic is NumPy's), a list's as given; matplotlib's errors"""
    import numpy as np
    if isinstance(err, np.ndarray):
        if err.dtype.kind in "USMm":
            _eb_refuse_units("")
        obj, shape = err.dtype.kind == "O", tuple(err.shape)
    else:
        # (a list of NumPy arrays becomes an object array of their items as Python numbers, as NumPy converts them)
        if np.iterable(err) and not isinstance(err, (str, bytes)):
            err = [e.tolist() if isinstance(e, np.ndarray) else e for e in err]
        obj, shape = True, _eb_shape(err)

    def fail():
        raise ValueError("'%serr' (shape: %s) must be a scalar or a 1D or (2, n) array-like whose shape matches "
                         "'%s' (shape: (%d,))" % (axis, shape, axis, n)) from None
    ok = (len(shape) == 0 or (len(shape) == 1 and shape[0] in (1, n)) or
          (len(shape) == 2 and shape[0] in (1, 2) and shape[1] in (1, n)))
    if not ok:
        fail()
    if isinstance(err, np.ndarray) and not obj:
        # (NumPy's own check, in the array's type: an unsigned array's negation wraps, a boolean one is refused)
        c = err[err == err]
        if np.any(c < -c):
            raise ValueError("'%serr' must not contain negative values" % axis)
        pair = np.broadcast_to(err, (2, n))
        return False, [pair[0][i] for i in range(n)], [pair[1][i] for i in range(n)]
    flat = err.reshape(-1).tolist() if isinstance(err, np.ndarray) else _eb_flat(err)
    for e in flat:
        _eb_refuse_units(e)
    if any(e is None for e in flat):
        raise ValueError("'%serr' must not contain None. Use NaN if you want to skip a value." % axis)
    if any(e == e and e < -e for e in flat):
        raise ValueError("'%serr' must not contain negative values" % axis)
    rows = err.tolist() if isinstance(err, np.ndarray) else err
    if len(shape) == 0:
        lo = hi = [rows] * n
    elif len(shape) == 1:
        lo = hi = list(rows) * n if shape[0] == 1 and n != 1 else list(rows)
    else:
        r = [list(row) * n if shape[1] == 1 and n != 1 else list(row) for row in rows]
        lo, hi = (r[0], r[0]) if shape[0] == 1 else (r[0], r[1])
    if n == 0:
        lo = hi = []
    return True, list(lo), list(hi)


def _errorbar_bars(self, xv, yv, xobj, yobj, xerr, yerr, lolims, uplims, xlolims, xuplims, every, ecol,
                   elinewidth, capsize):
    """errorbar's bars and caps, each direction's added as matplotlib adds them (the x ones first): (caplines,
    bar collections)"""
    import numpy as np
    n = len(xv)
    if capsize is None:
        capsize = rcParams["errorbar.capsize"]
    thick = (float(elinewidth) if elinewidth is not None else rcParams["lines.linewidth"]) * PT
    caplines, barlines = {"x": [], "y": []}, []
    carets = {8: "caretleftbase", 9: "caretrightbase", 10: "caretupbase", 11: "caretdownbase"}

    # (a cap's marker size 2 * capsize, else the lines' default, as matplotlib's; drawn after all the bars, as
    # matplotlib adds the caplines only once every direction's errors are accepted)
    ms = 2.0 * float(capsize) if capsize > 0 else float(rcParams["lines.markersize"])

    def cap(axis, cx, cy, m):
        # (a capline: its points drawn as the marker (a caret open, its base at the point, as matplotlib's),
        # its data as matplotlib's Line2D of them)
        pt = Points([float(v) for v in cx], [float(v) for v in cy], color=ecol, marker=carets.get(m, m),
                    size=ms / 2 * PT, legend_role="none")
        pt._xgiven, pt._ygiven, pt._z_line = list(cx), list(cy), 2
        pt._style_spec = {"marker": m, "linestyle": "None", "markersize": ms}
        caplines[axis].append(pt)

    for axis, dep, err, lo, up, indep, m, lom, him in (
            ("x", xv, xerr, xlolims, xuplims, yv, "|", 9, 8),
            ("y", yv, yerr, lolims, uplims, xv, "_", 10, 11)):
        if err is None:
            continue
        lo = [bool(v) for v in np.broadcast_to(np.asarray(lo, dtype=bool), (n,)).tolist()]
        up = [bool(v) for v in np.broadcast_to(np.asarray(up, dtype=bool), (n,)).tolist()]
        eobj, elo, ehi = _eb_errors(err, n, axis)
        # (each end dep - err and dep + err in the values' own arithmetic, as NumPy's arrays do it: an object
        # array (anything but a NumPy array) item by item in Python, a numeric array's items then Python's
        # numbers; two numeric arrays in NumPy, its type promotion and wrap-around included)
        dobj = xobj if axis == "x" else yobj

        def end(d, sgn, e):
            if eobj:
                return _eb_item(d) if not dobj else d, sgn * e
            return d, np.int64(sgn) * e

        def add(d, sgn, e):
            dv, p = end(d, sgn, e)
            if dobj and not eobj:
                p = _eb_item(p)
            return dv + p
        given = self._eb_given[0 if axis == "x" else 1]
        if any(isinstance(g, np.ndarray) and g.ndim > 1 for g in self._eb_given):
            # (a coordinate of more than one dimension: matplotlib's dep + signs * err broadcast as NumPy
            # broadcasts it (a column against the (2, n) signs), the two rows its lower and upper ends, each
            # coordinate raveled)
            # (in the values' own arithmetic, item by item as above: the broadcast found on index arrays)
            if isinstance(given, np.ndarray):
                gshape = np.atleast_1d(given).shape
                gvals = [np.atleast_1d(given).reshape(-1)[k] for k in range(int(np.prod(gshape)))]
                if given.dtype.kind == "O":
                    gvals = [_eb_item(v) if not isinstance(v, np.generic) else v for v in gvals]
            else:
                gshape = _eb_shape(given) or (1,)
                gvals = _eb_flat(given)
            try:
                gi, pi = np.broadcast_arrays(np.arange(len(gvals)).reshape(gshape), np.arange(2 * n).reshape(2, n))
            except ValueError:
                raise ValueError("operands could not be broadcast together with shapes %s (2,%d) "
                                 % (str(tuple(gshape)).replace(" ", ""), n)) from None
            rows = [(-(1 - int(l)), a) for l, a in zip(lo, elo)] + [(1 - int(u), b) for u, b in zip(up, ehi)]
            res = [add(gvals[g], *rows[q]) for g, q in zip(gi.reshape(-1).tolist(), pi.reshape(-1).tolist())]
            half = len(res) // 2
            low, high = res[:half], res[half:]
            other = self._eb_given[1 if axis == "x" else 0]
            indep = np.atleast_1d(np.asarray(other, dtype=float)).reshape(-1).tolist()
            if len(low) != n or len(indep) != n:
                raise ValueError("operands could not be broadcast together: %r with %d bars"
                                 % (tuple(np.shape(given)), n))
        else:
            low = [add(d, -(1 - int(l)), a) for d, l, a in zip(dep, lo, elo)]
            high = [add(d, 1 - int(u), b) for d, u, b in zip(dep, up, ehi)]
        idx = [i for i in range(n) if every[i]]
        segs = [((_elem_float(indep[i]), _elem_float(low[i])), (_elem_float(indep[i]), _elem_float(high[i])))
                if axis == "y" else
                ((_elem_float(low[i]), _elem_float(indep[i])), (_elem_float(high[i]), _elem_float(indep[i])))
                for i in idx]
        # (an end not finite is left out of its bar, as matplotlib's masked vertex: one end left, or none)
        segs = [tuple(q for q in s if all(math.isfinite(v) for v in q)) for s in segs]
        sx, sy = [], []
        for sg in segs:
            for q in sg:
                sx.append(q[0])
                sy.append(q[1])
            sx.append(None)
            sy.append(None)
        bars = _ErrorbarLines(self._add(_zed(Line(sx, sy, color=ecol, thickness=thick, legend_role="none"), self._eb_z)),
                              "collections.LineCollection")
        bars._segs = segs
        barlines.append(bars)
        # (the plain caps whenever any point has no limit, as matplotlib's nolims.any(): empty caplines when
        # errorevery selects none of those points)
        plain = [i for i in idx if not (lo[i] or up[i])]
        if any(not (lo[i] or up[i]) for i in range(n)) and capsize > 0:
            for ends in (low, high):
                pts = [ends[i] for i in plain]
                ind = [indep[i] for i in plain]
                cap(axis, *((ind, pts) if axis == "y" else (pts, ind)), m)
        for k, (lims, ends) in enumerate(((lo, high), (up, low))):
            sel = [i for i in idx if lims[i]]
            if not any(lims):
                continue
            # (the axis's direction read only for limits given, as matplotlib's: a read of the view, Axes._settle)
            inverted = (self.yaxis_inverted() if axis == "y" else self.xaxis_inverted())
            mk = him if inverted ^ bool(k) else lom
            ind = [indep[i] for i in sel]
            pts = [ends[i] for i in sel]
            cap(axis, *((ind, pts) if axis == "y" else (pts, ind)), mk)
            if capsize > 0:
                cap(axis, [xv[i] for i in sel], [yv[i] for i in sel], m)
    return [Line2D(self._add(_zed(pt, self._eb_z))) for pt in caplines["x"] + caplines["y"]], barlines
