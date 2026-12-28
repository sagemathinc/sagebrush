"""Axes.quiver's work. Imported when it is first called, so a plot without arrows doesn't load it."""

import math

from _graphics import Quiver, colormap
from matplotlib import rcParams
from matplotlib.pyplot import (
    _Artist, _K, _MaskError, _UNITS, _alpha_checked, _cmap, _f32, _pairwise_sum, _rgba_array, _rgba_css, _swatch
)


# matplotlib's Quiver.set properties (its PolyCollection's): those that change nothing drawn here, and the rest,
# which quiver refuses when they are not among its own keywords; any other keyword is matplotlib's AttributeError
_QUIVER_PROPS = {"UVC", "aa", "agg_filter", "alpha", "animated", "antialiased", "antialiaseds", "array", "capstyle", "clim",
                 "clip_box", "clip_on", "clip_path", "cmap", "color", "dashes", "ec", "edgecolor", "edgecolors", "facecolor",
                 "facecolors", "fc", "figure", "gid", "hatch", "hatch_linewidth", "hatchcolor", "in_layout", "joinstyle",
                 "label", "linestyle", "linestyles", "linewidth", "linewidths", "ls", "lw", "mouseover", "norm",
                 "offset_transform", "offsets", "path_effects", "paths", "picker", "pickradius", "rasterized", "sizes",
                 "sketch_params", "snap", "transOffset", "transform", "url", "urls", "verts", "verts_and_codes", "visible",
                 "zorder"}

_QUIVER_NOOP = {"aa", "animated", "antialiased", "antialiaseds", "gid", "in_layout", "mouseover", "picker", "pickradius",
                "rasterized", "snap"}

_NORM_SCALES = ("asinh", "function", "functionlog", "linear", "log", "logit", "symlog")


def quiver(self, *args, color=_K, cmap=None, norm=None, label=None, alpha=None, scale=None, scale_units=None,
           units="width", angles="uv", width=None, headwidth=3, headlength=5, headaxislength=4.5, minshaft=1,
           minlength=1, pivot="tail", **kw):
    import numpy as np
    from matplotlib.colors import Normalize
    if len(args) not in (2, 3, 4, 5):
        raise TypeError("quiver() takes from 2 to 5 positional arguments but %d were given" % len(args))
    data = kw.pop("data", None)
    if data is not None:
        from matplotlib.pyplot import _in_data
        color, cmap, norm, label, alpha, scale, scale_units, units, angles, width, headwidth, headlength, headaxislength, \
            minshaft, minlength, pivot, *args = (_in_data(data, v) for v in (
                color, cmap, norm, label, alpha, scale, scale_units, units, angles, width, headwidth, headlength,
                headaxislength, minshaft, minlength, pivot, *args))
    # (matplotlib's _parse_args: each argument at least 1-d)
    A = [np.atleast_1d(np.asarray(a)) for a in args]
    X = Y = C = None
    if len(A) in (2, 3):
        U, V = A[0], A[1]
        C = A[2] if len(A) == 3 else None
    else:
        X, Y, U, V = A[:4]
        C = A[4] if len(A) == 5 else None
    for name, a in (("X", X), ("Y", Y)):
        if a is not None and a.dtype.kind not in "biuf":
            raise NotImplementedError("quiver: %s of %s values (matplotlib's unit conversion: categories, dates) is "
                                      "not supported by Sagebrush's matplotlib" % (name, a.dtype))
    if U.ndim > 2:
        raise ValueError("too many values to unpack (expected 2, got %d)" % U.ndim)
    nr, nc = (1, U.shape[0]) if U.ndim == 1 else U.shape
    if X is not None:
        X, Y = X.ravel(), Y.ravel()
        if len(X) == nc and len(Y) == nr:
            X, Y = (g.ravel() for g in np.meshgrid(X, Y))
        elif len(X) != len(Y):
            raise ValueError("X and Y must be the same size, but X.size is %d and Y.size is %d." % (X.size, Y.size))
    else:
        X, Y = (g.ravel() for g in np.meshgrid(np.arange(nc), np.arange(nr)))
    n = len(X)
    if not isinstance(pivot, str):
        raise AttributeError("'%s' object has no attribute 'lower'" % type(pivot).__name__)
    pivot = "middle" if pivot.lower() == "mid" else pivot.lower()
    if pivot not in ("tail", "middle", "tip"):
        raise ValueError("%r is not a valid value for pivot. Supported values are 'tail', 'middle', 'tip'" % (pivot,))
    # (the arrows' colors, matplotlib's facecolors: color, 'k' unless given, None the patch default)
    if color is _K:
        color = "k"
    elif color is None:
        color = rcParams["patch.facecolor"]
    fc = _rgba_array(color)
    alpha = _alpha_checked(alpha)
    if alpha is not None:
        fc = _rgba_array(color, alpha)
    cmap = _cmap(cmap)
    if norm is not None and not isinstance(norm, Normalize):
        if not isinstance(norm, str):
            raise TypeError("'norm' must be an instance of matplotlib.colors.Norm, str or None, not a %s" % type(norm).__name__)
        if norm not in _NORM_SCALES:
            raise ValueError("%r is not a valid value for norm." % (norm,))
        if norm != "linear":
            raise NotImplementedError("quiver(norm=%r): only a linear norm (Normalize) is supported by Sagebrush's "
                                      "matplotlib yet" % (norm,))
        norm = Normalize()
    for k in kw:
        if k not in _QUIVER_PROPS:
            raise AttributeError("Quiver.set() got an unexpected keyword argument %r" % (k,))
        if k not in _QUIVER_NOOP:
            raise NotImplementedError("quiver(%s=...): the Quiver property %r is not supported by Sagebrush's "
                                      "matplotlib yet" % (k, k))
    for name, u in (("units", units), ("scale_units", scale_units)):
        if not (u is None and name == "scale_units") and (not isinstance(u, str) or u not in _UNITS):
            raise ValueError("%r is not a valid value for units." % (u,))
    if units != "width":
        raise NotImplementedError("quiver(units=%r): Sagebrush's matplotlib measures arrows in axes widths (units='width')" % (units,))
    if scale_units not in (None, "width", "xy"):
        raise NotImplementedError("quiver(scale_units=%r): Sagebrush's matplotlib has 'width' and 'xy'" % (scale_units,))
    deg2rad = ("ufunc 'deg2rad' not supported for the input types, and the inputs could not be safely coerced to any "
               "supported types according to the casting rule ''safe''")
    thetas = None
    if isinstance(angles, str):
        if angles not in ("uv", "xy"):
            raise TypeError(deg2rad)
    else:
        T = np.atleast_1d(np.asarray(angles))
        if T.dtype.kind not in "biuf":
            raise TypeError(deg2rad)
        # (degrees, counterclockwise from the x axis on the screen; one not finite is 0, as matplotlib's)
        thetas = [math.radians(t) if math.isfinite(t) else 0.0 for t in T.astype(float).ravel().tolist()]
    for name, v in (("scale", scale), ("width", width)):
        if isinstance(v, str):
            raise TypeError("can't multiply sequence by non-int of type 'numpy.float64'")
    head = [float(v) for v in (headwidth, headlength, headaxislength, minshaft, minlength)]
    # (matplotlib's set_UVC: U, V and C flattened, each not finite value masking its arrow; each as many as the
    # arrows or one)
    vals, bad = {}, {}
    cplx = any(a is not None and a.dtype.kind == "c" for a in (U, V))
    for name, a in (("U", U), ("V", V), ("C", C)):
        if a is None:
            continue
        if a.dtype.kind == "c":
            if name == "C":
                raise NotImplementedError("quiver: complex %s is not supported by Sagebrush's matplotlib" % name)
            # (complex U or V: kept as complex here, an arrow not finite in either part masked, as matplotlib's
            # masked_invalid; combined into the arrows below)
            vals[name] = [complex(v) for v in a.ravel().tolist()]
            bad[name] = [not (math.isfinite(v.real) and math.isfinite(v.imag)) for v in vals[name]]
            continue
        if a.dtype.kind not in "biuf":
            raise TypeError("ufunc 'isfinite' not supported for the input types, and the inputs could not be safely "
                            "coerced to any supported types according to the casting rule ''safe''")
        vals[name] = [float(v) for v in a.ravel().tolist()]
        bad[name] = [not math.isfinite(v) for v in vals[name]]
    for name in ("U", "V", "C"):
        if name in vals and len(vals[name]) not in (n, 1):
            raise ValueError("Argument %s has a size %d which does not match %d, the number of arrow positions"
                             % (name, len(vals[name]), n))
    sizes = [len(v) for v in vals.values()]
    m = 0 if 0 in sizes else max(sizes)  # (the mask's length: U's, V's and C's broadcast)
    mask = [any(b[i % len(b)] for b in bad.values()) for i in range(m)]
    if C is not None and any(mask) and len(vals["C"]) != m:
        raise _MaskError("Mask and data not compatible: data size is %d, mask size is %d." % (len(vals["C"]), m))
    Uf = [1.0 if b else v for v, b in zip(vals["U"], bad["U"])]
    Vf = [1.0 if b else v for v, b in zip(vals["V"], bad["V"])]
    k = 0 if 0 in (len(Uf), len(Vf)) else max(len(Uf), len(Vf))  # (the vectors: U's and V's broadcast)
    # (matplotlib's arrows are U + V*1j in NumPy's dtype for it: complex64 when V is float16, float32 or complex64
    # and U is too, or bool or an integer of at most 16 bits; then their lengths and the autoscale's mean are
    # float32, and with scale_units None and angles not 'xy' the arrows' lengths and what they are compared with)
    single = _quiver_single(U.dtype, V.dtype)
    if cplx:
        # (complex U or V, as matplotlib 3.11.1 draws them: its arrows are U + V*1j, computed in their dtype, so
        # (Re U - Im V, Im U + Re V), no warning. With angles or scale_units 'xy' it casts them to real (a
        # ComplexWarning per cast: two with angles 'xy' alone and no scale, else one) and what it draws then depends on the axes'
        # scales: modelled for imaginary parts of 0 only (the real parts, every way); with another one refused. A
        # combination that overflows (finite parts, a sum that isn't) isn't modelled either: refused)
        xy = (angles == "xy", scale_units == "xy")
        imag = any(isinstance(v, complex) and v.imag != 0 for v in Uf + Vf)
        if any(xy) and imag:
            raise NotImplementedError("quiver: complex U or V with a nonzero imaginary part and angles or scale_units "
                                      "'xy' is not supported by Sagebrush's matplotlib")
        if any(xy):
            import warnings as _warnings
            for _ in range(2 if xy == (True, False) and scale is None else 1):
                _warnings.warn("Casting complex values to real discards the imaginary part",
                               np.exceptions.ComplexWarning, stacklevel=2)
            Uf, Vf = [complex(v).real for v in Uf], [complex(v).real for v in Vf]
        else:
            # (in single precision when complex64, as matplotlib's arithmetic in that dtype)
            Ux, Vx = [], []
            for i in range(k):
                a, b = complex(Uf[i % len(Uf)]), complex(Vf[i % len(Vf)])
                re, im = a.real - b.imag, a.imag + b.real
                if single:
                    re, im = _f32(re), _f32(im)
                if not (math.isfinite(re) and math.isfinite(im)):
                    raise NotImplementedError("quiver: complex U and V whose arrows U + V*1j overflow are not "
                                              "supported by Sagebrush's matplotlib")
                Ux.append(re)
                Vx.append(im)
            Uf, Vf = Ux, Vx
    if thetas is not None and not (len(thetas) in (1, k) or k == 1):
        raise ValueError("operands could not be broadcast together with shapes (%d,8) (%d,1) " % (k, len(thetas)))
    # (NumPy's abs of U + V*1j: float32 for complex64)
    from _graphics import _np_abs
    mags = [_np_abs(Uf[i % len(Uf)], Vf[i % len(Vf)], single) for i in range(k)]
    if scale is None:
        if scale_units == "xy":
            raise NotImplementedError("quiver(scale_units='xy') needs scale= in Sagebrush's matplotlib")
        # (matplotlib's autoscaling: the mean of the drawn arrows' lengths about a 1.8 * max(10, sqrt(N))-th
        # of the axes' width; NaN with none drawn)
        drawn = [a for i, a in enumerate(mags) if not (m and mask[i % m])]
        # (over matplotlib's span: the Axes' width in pixels mapped back to widths, 1 give or take its rounding)
        try:
            fw = self.figure._size[0] * self.figure.dpi
            pos = self._active_position()
            x0, x1 = pos.x0 * fw, pos.x1 * fw
            span = x1 * (1.0 / (x1 - x0)) - x0 * (1.0 / (x1 - x0))
        except Exception:
            span = 1.0
        if not (math.isfinite(span) and span > 0):
            span = 1.0
        if single:
            # (float32 as NumPy's mean and matplotlib's products with Python floats)
            amean = _f32(_pairwise_sum(drawn, _f32) / len(drawn)) if drawn else math.nan
            # (each Python float cast to float32 first, as NumPy's weak scalars are)
            scale_v = _f32(_f32(_f32(1.8) * amean) * _f32(max(10.0, math.sqrt(n)))) / span
        else:
            amean = _pairwise_sum(drawn, float) / len(drawn) if drawn else math.nan
            scale_v = 1.8 * amean * max(10.0, math.sqrt(n)) / span
    else:
        scale_v = float(scale)
    width_v = 0.06 / min(max(math.sqrt(n), 8.0), 25.0) if width is None else float(width)
    if C is not None:
        # (mapped: norm (autoscaled from the drawn arrows' values, as matplotlib's) then cmap; alpha one for
        # all or one per value)
        if isinstance(alpha, np.ndarray) and alpha.size != len(vals["C"]):
            raise ValueError('Data array shape, (%d,) is incompatible with alpha array shape, %s. This can occur with '
                             'the deprecated behavior of the "flat" shading option, in which a row and/or column of '
                             'the data array is dropped.' % (len(vals["C"]), tuple(alpha.shape)))
        good = C.ravel()[np.array([i for i in range(len(vals["C"])) if not (mask[i % m] if m else False)], dtype=int)]
        norm = norm if norm is not None else Normalize()
        if good.size and norm.vmin is None:
            norm.vmin = good.min()
        if good.size and norm.vmax is None:
            norm.vmax = good.max()
        name = cmap or rcParams["image.cmap"]
        al = None if alpha is None else [float(a) for a in alpha.ravel().tolist()] if isinstance(alpha, np.ndarray) else [float(alpha)]

        def fills():
            # (at draw time, as matplotlib maps them: the norm and cmap as they are then; a colormap's own alpha
            # each arrow's, an explicit alpha replacing it; the legend's next swatch the first arrow's color)
            out, it = [], iter(norm(good).tolist() if good.size else [])
            for i in range(len(vals["C"])):
                if m and mask[i % m]:
                    out.append(None)
                    continue
                t, ai = float(next(it)), al[i % len(al)] if al else None
                # (a colormap's: alpha as its __call__ applies it, a "bad" (NaN) value's zeros kept)
                css, a = (colormap(t, name), 1.0 if ai is None else ai) if isinstance(name, str) else _rgba_css(name(t, alpha=ai))
                out.append((css, a))
            p.swatch = _swatch(out[0] if out else None)
            return out
    else:
        fills = lambda: [_rgba_css(r) for r in fc]  # (at draw time: SVG or PNG rounding)
    # (each arrow: its tail, and its vector or None where masked)
    us = [None if (m and mask[i % m]) or not k else Uf[i % len(Uf)] for i in range(n)]
    vs = [None if (m and mask[i % m]) or not k else Vf[i % len(Vf)] for i in range(n)]
    # (the legend's swatch: the first of the colors given until the arrows are drawn, as matplotlib's)
    swatch = _swatch(_rgba_css(fc[0]) if fc else None)
    p = Quiver(X.tolist(), Y.tolist(), us, vs, scale_v, width_v, color=swatch, fills=fills, label=label,
               angles=angles if thetas is None else None, thetas=thetas, scale_units=scale_units, pivot=pivot,
               headwidth=head[0], headlength=head[1], headaxislength=head[2], minshaft=head[3], minlength=head[4],
               single=single and scale_units is None and angles != "xy")
    p.swatch = swatch
    self._unstale()  # (matplotlib's add_collection reads the view before the collection's data is in)
    art = _Artist(self._add(p), "quiver.Quiver")
    art.N, art.scale, art.width = n, scale_v if scale is None else scale, width_v if width is None else width
    art.X, art.Y, art.XY = X, Y, np.column_stack((X, Y))
    # (U and V flattened, copies, a masked value 1, as matplotlib's)
    # (an entry not finite filled with 1, as matplotlib's masked U and V: a complex one when either part isn't)
    art.U, art.V = [np.where(np.isfinite(a), a, 1) if a.dtype.kind in "fc" and not np.all(np.isfinite(a)) else a
                    for a in (U.flatten(), V.flatten())]
    art.pivot, art.angles, art.scale_units, art.units = pivot, angles, scale_units, units
    return art


def _quiver_single(du, dv):
    """Whether NumPy's U + V*1j is complex64 for U and V of these dtypes (NumPy 2.5.1's promotion, V*1j a Python
    complex scalar's: complex64 from float16, float32 or complex64, else complex128)"""
    def fits(d, ints):
        return d.kind == "b" or (d.kind in "iu" and d.itemsize <= ints) or (d.kind == "f" and d.itemsize <= 4) or \
            (d.kind == "c" and d.itemsize <= 8)
    return fits(dv, 0) and fits(du, 2) and dv.kind != "b"
