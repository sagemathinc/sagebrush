"""fill3 (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

The rules are those of the documentation's page on fill3: which vectors and matrices X, Y and Z may be, and what C
means.  Where that page leaves the meaning of C open, the call is refused."""

import _matlab as _m
from _matlab import _err
from _matlab_fn import bi

_NUMERIC = ("double", "single", "int8", "int16", "int32", "int64", "uint8", "uint16", "uint32", "uint64")


def _numbers(v, what):
    """a real numeric vector or matrix, as a matrix of doubles"""
    if _m.class_(v) not in _NUMERIC:
        raise _err("fill3: %s must be numeric%s." % (what, " or a color name" if what == "C" else " (datetime, duration and categorical "
                                                     "coordinates aren't supported in Sagebrush yet)"))
    if len(_m._dims(v)) > 2:
        raise _err("fill3: %s must be a vector or a matrix." % what)
    if _m._farr(v).dtype.kind == "c":
        raise _err("fill3: %s must be real." % what)
    M = _m._mat(v).astype(float)
    if M.size == 0:
        raise _err("fill3: %s is empty." % what)
    return M


def _regions(xyz):
    """(X, Y, Z as matrices with a region in each column, whether the matrices given had them in their rows)"""
    Ms = [_numbers(v, n) for v, n in zip(xyz, "XYZ")]
    full = {M.shape for M in Ms if 1 not in M.shape}
    lengths = {M.size for M in Ms if 1 in M.shape}
    if len(full) > 1:
        raise _err("fill3: the matrices among X, Y and Z must have the same size.")
    if len(lengths) > 1:
        raise _err("fill3: the vectors among X, Y and Z must have the same length.")
    if not full:
        return [M.reshape(-1, 1) for M in Ms], False
    (m, n), = full
    # (a vector goes with the columns, a square matrix's too, or with the rows if only their length is its own)
    turned = bool(lengths) and lengths != {m}
    if turned and lengths != {n}:
        raise _err("fill3: a vector's length must be one of the dimensions of the matrices.")
    regions = m if turned else n
    np = _m.np
    return [np.repeat(M.reshape(-1, 1), regions, axis=1) if 1 in M.shape else M.T if turned else M for M in Ms], turned


def _colors(c, m, n, turned):
    """what C says for n regions of m vertices: ("one", rgb), ("flat", a value each region) or ("interp", an m-by-n
    matrix, a value each vertex)"""
    from _matlab_plot import _color
    if _m._istext(c):
        rgb = _color(c)
        if rgb == "none":
            raise _err("fill3: C must be a color; for no fill, set FaceColor to 'none'.")
        return "one", rgb
    C = _numbers(c, "C")
    if _m.np.isinf(C).any():
        raise _err("fill3: C must not be infinite.")
    if C.shape == (1, 3):
        v = C[0].tolist()
        if all(0 <= t <= 1 for t in v):
            if n == 3:
                raise _err("fill3: with three regions, this C could be an RGB triplet or a value for each region: give the values as a "
                           "column, or the color by its name or as FaceColor.")
            return "one", tuple(v)
        if n != 3 and (m, n) != (3, 1):
            raise _err("fill3: an RGB triplet's values must be from 0 to 1.")
    if 1 in C.shape and C.size == n:
        return "flat", C.reshape(-1)
    if n == 1 and 1 in C.shape and C.size == m:
        return "interp", C.reshape(-1, 1)
    if n > 1 and C.shape == ((n, m) if turned else (m, n)):
        return "interp", C.T if turned else C
    raise _err("fill3: C must be a color name, an RGB triplet, a vector with a value for each region, or a matrix of the size of X, Y and Z.")


@bi("fill3")
def fill3_(nargout, *args):
    """fill3(X, Y, Z, C), fill3(X1, Y1, Z1, C1, ..., Xn, Yn, Zn, Cn), fill3(ax, ...), then names and values: polygons
    in 3-D, a Patch for each column"""
    import _matlab_plot as P
    given = args[1:] if args and isinstance(args[0], P.Axes) else args
    groups, k = [], 0
    while k < len(given) and not _m._istext(given[k]):
        g = given[k:k + 4]
        if len(g) < 4 or any(_m._istext(v) for v in g[:3]):
            raise _err("fill3: each group of polygons needs X, Y, Z and C.", "MATLAB:minrhs")
        XYZ, turned = _regions(g[:3])
        groups.append((XYZ, _colors(g[3], *XYZ[0].shape, turned)))
        k += 4
    if not groups:
        raise _err("fill3: X, Y, Z and C are needed.", "MATLAB:minrhs")
    if (len(given) - k) % 2 or not all(_m._istext(v) for v in given[k::2]):
        raise _err("fill3: the properties after the polygons must be names, each with its value.")
    # (nothing is drawn or cleared before every group is known to be right)
    ax, rest = P._axes_arg(args)
    props = {_m._text(rest[i]): rest[i + 1] for i in range(k, len(rest) - 1, 2)}
    view3 = not ax.holding()
    ax.newplot()
    if view3:
        ax.props["View"] = _m.np.array([[-37.5], [30.0]])
    out = []
    for (X, Y, Z), (how, C) in groups:
        for j in range(X.shape[1]):
            p = P.Patch(ax)
            p.props["XData"], p.props["YData"] = _m._unmat(X[:, j]), _m._unmat(Y[:, j])
            p.set_prop("ZData", _m._unmat(Z[:, j]))
            if how == "one":
                p.props["FaceColor"] = P._rgb_value(C)
            else:
                v = _m._unmat(C[j:j + 1] if how == "flat" else C[:, j])
                p.props["CData"], p.props["FaceVertexCData"], p.props["FaceColor"] = v, _m.cp(v), _m.Char(how)
            P._make(p, props)
            out.append(p)
    return P._harr(out) if nargout else _m.NOVAL
