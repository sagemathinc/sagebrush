"""tilenum and tilerowcol: the numbers and the places of a tiled layout's tiles (lib/_matlab_fn/__init__.py: a file for
each area, loaded at its first call)."""

import numpy as np

import _matlab as _m
from _matlab import _arr, _box, _dims, _err
from _matlab_fn import bi


def _is_handle(v):
    return isinstance(v, _m.HandleObj) or type(v) is _m.HandleArr


def _layout(name, t):
    """(rows, columns, whether the numbers go down the columns) of the layout t, one with a fixed grid"""
    if not isinstance(t, _m._plot_module().TiledLayout):
        raise _err("%s: the first of two or more inputs must be a tiled layout." % name)
    t.check_valid()
    if t.flow:
        raise _err("%s: a layout made with \"%s\" has no fixed grid; give its axes instead." % (name, t.flow))
    m, n = (int(v) for v in _arr(t.props["GridSize"]).reshape(-1))
    return m, n, _by_columns(t)


def _by_columns(t):
    return _m._text(t.props["TileIndexing"]) == "columnmajor"


def _whole(name, what, v):
    """v's elements as doubles, all positive integers"""
    a = _arr(v) if type(v) in (float, int, np.ndarray) else None
    if a is None or a.dtype.kind not in "fiu":
        raise _err("%s: %s must be positive integers." % (name, what))
    a = a.astype(np.float64)
    if not np.all(np.isfinite(a) & (a >= 1) & (a == np.floor(a))):
        raise _err("%s: %s must be positive integers." % (name, what))
    return a


def _tiles(name, v):
    """(tile, row, column) of the upper left tile of each axes in v, and the size of v"""
    if not _is_handle(v):
        if type(v) is np.ndarray and v.size == 0:
            # (what Children is in a layout without axes)
            return [], _dims(v)
        raise _err("%s: the input must be axes in a tiled layout." % name)
    p = _m._plot_module()
    out = []
    for a in _m._handles(v):
        if isinstance(a, p.GObj):
            a.check_valid()
        if isinstance(a, (p.Legend, p.Colorbar)):
            raise _err("%s: the tile of a %s is not supported in Sagebrush." % (name, a.TYPE))
        if not isinstance(a, p.Axes) or not a.in_tiles() or not getattr(a, "tile", None):
            raise _err("%s: each object must be an axes in a tiled layout." % name)
        i, j = divmod(min(a.grid[2]) - 1, a.grid[1])
        out.append((a.tile[0], i + 1, j + 1))
    return out, _dims(v)


def _shaped(values, dims):
    # (dims are MATLAB's, first dimension first; an array here has them reversed)
    return _box(np.array(values, dtype=np.float64).reshape(tuple(reversed(dims))))


@bi("tilenum")
def tilenum_(nargout, x, *at):
    """tilenum(t, row, col): the numbers of the tiles there in the layout t, NaN outside it; tilenum(ax): those of axes"""
    if nargout > 1:
        raise _err("Too many output arguments.", "MATLAB:maxlhs")
    if not at:
        tiles, dims = _tiles("tilenum", x)
        return _shaped([k for k, _, _ in tiles], dims)
    if len(at) == 1:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    if len(at) > 2:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    m, n, down = _layout("tilenum", x)
    r, c = _whole("tilenum", "the rows", at[0]), _whole("tilenum", "the columns", at[1])
    if _dims(at[0]) != _dims(at[1]):
        raise _err("tilenum: the rows and the columns must have the same size.")
    k = (c - 1) * m + r if down else (r - 1) * n + c
    return _box(np.where((r <= m) & (c <= n), k, np.nan))


@bi("tilerowcol")
def tilerowcol_(nargout, x, *at):
    """[row, col] = tilerowcol(t, k): where the tiles numbered k are in the layout t, NaN for those it doesn't have;
    [row, col] = tilerowcol(ax): where axes are"""
    if nargout > 2:
        raise _err("Too many output arguments.", "MATLAB:maxlhs")
    if len(at) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    if not at:
        tiles, dims = _tiles("tilerowcol", x)
        out = [_shaped([i for _, i, _ in tiles], dims), _shaped([j for _, _, j in tiles], dims)]
    else:
        m, n, down = _layout("tilerowcol", x)
        k = _whole("tilerowcol", "the tile numbers", at[0])
        run = m if down else n
        a, b = np.floor((k - 1) / run) + 1, np.mod(k - 1, run) + 1
        there = k <= m * n
        out = [_box(np.where(there, v, np.nan)) for v in ((b, a) if down else (a, b))]
    return out if nargout > 1 else out[0]
