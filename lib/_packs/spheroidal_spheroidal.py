"""Spheroidal wave functions (engine/algo-spheroidal-spheroidal), for scipy.special's pro_* and obl_*."""

import numpy as np
import _algos

_CV, _ANGULAR, _RADIAL1, _RADIAL2 = range(4)
_KINDS = {"cv": _CV, "ang1": _ANGULAR, "rad1": _RADIAL1, "rad2": _RADIAL2}
# Levels of precision a call may use at first (up to 768 bits), and with the next ones: each further level needs more
# memory, which a call must know before it starts.
_FIRST, _NEXT = 3, 5


def values(what, oblate, m, n, c, cv=None, x=None):
    """The values and slopes at float64 columns of one length: NaN where a function has none."""
    out = np.full(m.size, np.nan), np.full(m.size, np.nan)
    good = (m >= 0) & (n >= m) & (n < np.inf) & (m == np.floor(m)) & (n == np.floor(n)) & np.isfinite(c)
    for a in (cv, x):
        if a is not None:
            good &= ~np.isnan(a)
    places = np.flatnonzero(good)
    if places.size == 0:
        return out
    cols = [None if a is None else a[places] for a in (m, n, c, x, cv)]

    def starts():
        m, n, c = cols[:3]
        return np.flatnonzero((m[1:] != m[:-1]) | (n[1:] != n[:-1]) | (c[1:] != c[:-1])) + 1

    # (places of one mode share most of the work, so they go side by side)
    new = starts()
    if new.size:
        order = np.lexsort((cols[2], cols[1], cols[0]))
        places = places[order]
        cols = [None if a is None else a[order] for a in cols]
        new = starts()
    size, at, levels, alone = places.size, 0, _FIRST, False
    while at < size:
        k = int(np.searchsorted(new, at, side="right"))
        one = int(new[k]) if k < new.size else size  # where the mode at `at` ends
        end = one if alone else size
        part = [None if a is None else a[at:end] for a in cols]
        far = part[3][part[3] >= 1.1] if what == _RADIAL2 else ()
        low = far.min() if len(far) else 9.0
        try:
            got = _algos.call("spheroidal", "spheroidal", part, (what, oblate, part[1].max(), np.abs(part[2]).max(), low, levels))
        except MemoryError:
            if end == one:
                raise
            # (all modes are admitted by the largest n and c and the most bits any of them needed: one by one they may do)
            alone, levels = True, _FIRST
            continue
        done = int(got[2][0])
        for a, b in zip(out, got):
            a[places[at:at + done]] = b[:done]
        at += done
        if at < end:
            levels = max(_NEXT, levels + 1)
        elif alone:
            levels = _FIRST
    return out


def _scalar(what, oblate, m, n, c, *rest):
    """The same at one place, all Python floats: the common call, without the work on columns."""
    if not (0 <= m <= n < np.inf and m == m // 1 and n == n // 1 and abs(c) < np.inf) or any(a != a for a in rest):
        return np.float64(np.nan), np.float64(np.nan)
    cv, x = (None,) * (2 - len(rest)) + tuple(np.array([a]) for a in rest)
    low = rest[-1] if what == _RADIAL2 and rest[-1] >= 1.1 else 9.0
    part, levels = (np.array([m]), np.array([n]), np.array([c]), x, cv), _FIRST
    while True:
        value, slope, done = _algos.call("spheroidal", "spheroidal", part, (what, oblate, n, abs(c), low, levels))
        if done[0]:
            return value[0], slope[0]
        levels = max(_NEXT, levels + 1)


def ufunc(f, args, kw, loop):
    """The call f(*args, **kw) of a function named pro_ang1, obl_rad2_cv, ... as SciPy's ufunc of that name takes it."""
    name = f.__name__
    family, kind, *given = name.split("_")
    what = _KINDS[kind]
    nin, nout = 3 + (what != _CV) + len(given), 1 + (what != _CV)
    if not kw and len(args) == nin and all(type(a) is float or type(a) is int and abs(a) <= 2**53 for a in args):
        got = _scalar(what, float(family == "obl"), *map(float, args))
        return got if nout == 2 else got[0]
    if not nin <= len(args) <= nin + nout:
        raise TypeError("%s() takes from %d to %d positional arguments but %d were given" % (name, nin, nin + nout, len(args)))
    subok = np._check_subok(kw.pop("subok", True))
    where = kw.pop("where", True)
    if len(args) > nin:
        if "out" in kw:
            raise TypeError("cannot specify 'out' as both a positional and keyword argument")
        if any(a is Ellipsis for a in args[nin:]):
            raise TypeError("out=... is only allowed as a keyword argument.")
        args, kw["out"] = args[:nin], args[nin:] + (None,) * (nin + nout - len(args))
    out = kw.pop("out", (None,) * nout)
    for k in kw:
        if k in ("casting", "order", "dtype", "signature"):
            raise NotImplementedError("scipy.special.%s: keyword argument %s is not supported in Sagebrush" % (name, k))
        raise TypeError("%s() got an unexpected keyword argument '%s'" % (name, k))
    scalar = out is not Ellipsis  # (out=... asks for arrays)
    if not scalar:
        out = (None,) * nout
    elif type(out) is not tuple:
        if nout > 1:
            raise TypeError("'out' must be a tuple of arrays")
        out = (out,)
    elif len(out) != nout:
        raise ValueError("The 'out' tuple must have exactly one entry per ufunc output")
    if any(a is Ellipsis for a in out):
        raise TypeError("must use `...` as `out=...` and not per-operand/in a tuple")
    if any(a is not None and not isinstance(a, np.ndarray) for a in out):
        raise TypeError("return arrays must be of ArrayType")
    # (every one of them, before the first is written)
    np._out_writeable(out)
    c, arrs = loop(name, args, False)
    # (a Python integer beside booleans is NumPy's integer)
    if any(type(x) is int for x in args) and all(a.dtype.kind == "b" for x, a in zip(args, arrs) if type(x) not in (int, float)):
        c = "d"
    for i, a in enumerate(out):
        if a is not None and not np.can_cast(np.dtype(c), a.dtype, "same_kind"):
            raise np._UFuncTypeError("Cannot cast ufunc '%s' output%s from %r to %r with casting rule 'same_kind'"
                                     % (name, " %d" % (nin + i) if nout > 1 else "", np.dtype(c), a.dtype))
    mask = None if where is True else np._where_mask(None, where, None)
    # (an array given for the results takes part in the broadcast, but isn't stretched)
    shapes = [a.shape for a in (*arrs, *out, mask) if a is not None]
    try:
        shape = np.broadcast_shapes(*shapes)
    except ValueError:
        raise ValueError("operands could not be broadcast together with shapes %s " % " ".join(str(x).replace(", ", ",") for x in shapes)) from None
    for a in out:
        if a is not None and a.shape != shape:
            raise ValueError("non-broadcastable output operand with shape %s doesn't match the broadcast shape %s"
                             % tuple(str(x).replace(", ", ",") for x in (a.shape, shape)))
    size = 1
    for d in shape:
        size *= d
    from _numpy import _admit_work
    _admit_work(size * (nin + nout + 4) * 8, "scipy.special." + name)
    cols = [np.broadcast_to(a.astype(c), shape).ravel().astype("d") for a in arrs]
    m, n, g = cols[:3]
    if mask is not None:
        mask = np.broadcast_to(mask, shape)
        m = np.where(mask.ravel(), m, np.nan)  # (what isn't asked for isn't computed)
    got = values(what, float(family == "obl"), m, n, g, cols[3] if given else None, cols[-1] if what != _CV else None)
    results = []
    for i, (a, into) in enumerate(zip(got, out)):
        a = a.astype(c).reshape(shape)
        if into is not None:
            if mask is None:
                into[...] = a
            else:
                into[mask] = a[mask]
            results.append(into)
        else:
            results.append(np._ufunc_result(f, args, a, subok, scalar, i))
    return results[0] if nout == 1 else tuple(results)


def sequence(oblate, m, n, c):
    """The characteristic values of the modes (m, m), (m, m + 1), ..., (m, n)."""
    if not (np.isscalar(m) and np.isscalar(n) and np.isscalar(c)):
        raise ValueError("Arguments must be scalars.")
    if any(isinstance(a, (str, bytes)) for a in (m, n)):
        raise TypeError("ufunc 'floor' not supported for the input types, and the inputs could not be safely "
                        "coerced to any supported types according to the casting rule ''safe''")
    if m != np.floor(m) or n != np.floor(n):
        raise ValueError("Modes must be integers.")
    if isinstance(c, (str, bytes, complex)):
        raise TypeError("must be real number, not %s" % type(c).__name__)
    if m < 0:
        raise ValueError("Modes must be nonnegative.")
    if n < m - 1:
        raise ValueError("negative dimensions are not allowed")
    if not n < np.inf:
        raise OverflowError("cannot convert float infinity to integer")
    n = np.arange(int(m), int(n) + 1).astype("d")
    return values(_CV, float(oblate), np.full(n.size, float(m)), n, np.full(n.size, float(c)))[0]
