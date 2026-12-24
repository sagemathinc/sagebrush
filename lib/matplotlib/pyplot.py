"""matplotlib.pyplot for sagebrush: the commonly used subset, drawn as SVG.

    import matplotlib.pyplot as plt
    plt.plot([1, 2, 3], [1, 4, 9], 'o-', label='squares')
    plt.xlabel('n'); plt.legend(); plt.show()

Supported: figure, subplots, subplot, plot (format strings), scatter, bar,
barh, hist, fill_between, fill, errorbar, step, axhline, axvline, hlines, vlines,
twinx, text, annotate,
title, xlabel, ylabel, xlim, ylim, xscale/yscale ('log'), semilogx, semilogy,
loglog, xticks, yticks, arrow, table, sca,
grid, legend, axis, suptitle, savefig (SVG), show, close, gcf, gca, clf;
contourf and colorbar; GridSpec (matplotlib.gridspec) and add_axes; the shapes
of matplotlib.patches (Rectangle, Circle, Ellipse, Polygon) by add_patch; rc and
rcParams font sizes; $...$ math in any text (matplotlib's mathtext subset).
In the notebook, figures made in a cell are shown when it finishes (as in
Jupyter); on the command line show() writes an SVG file and prints its path.
"""

import math
import operator
import os
import sys as _sys
import re as _re
from collections.abc import MappingView as _MappingView, Sequence as _Sequence
from _graphics import image_rgba as _image_rgba, png_url as _png_url, rgb_bytes as _rgb
from _graphics import Primitive as _Primitive, _fmt as _svg_num, _finite
from _graphics import (InlineFigure as _InlineFigure, Panel, Line, Points, Polygon, Rects, Text, Arrow, AxLine, Image, Quiver, render_svg, render_frame,
                       show as _show, save_svg, TAB10, to_color as _css, colormap, describe_svg, mpl_ticks, DASHES,
                       LEGEND_LOCS as _LEGEND_LOCS, pixel_size as _pixel_size)
from matplotlib.colors import to_rgba as _to_rgba, CSS4_COLORS as _CSS4_COLORS, Colormap as _Colormap, \
    _named_changed
# (one rcParams: matplotlib's, with its defaults and its key checks)
from matplotlib import rcParams, rcParamsDefault, rcParamsOrig, rc, rcdefaults, rc_context
from matplotlib import style
try:
    from matplotlib import _names
except ImportError:  # (this file under CPython, loaded by path: matplotlib's own package, without _names)
    class _names:
        AXES = FIGURE = PYPLOT = ()
try:
    from _not_yet import hint_known as _hint_known, missing as _missing
except ImportError:  # (this file under CPython, loaded by path: no hook, the plain AttributeError)
    def _hint_known(what, label, names):
        return None

    def _missing(msg, name, mod):
        return AttributeError(msg)

PT = 100 / 72  # pixels per point at 100 dpi


def to_color(c, default=None):
    """A color given to pyplot as CSS for the SVG, checked as matplotlib
    checks colors: one it does not know is its ValueError.  What reaches the
    SVG is a CSS name or hex the program gave, or hex made from to_rgba's
    numbers ("rgba(r, g, b, a)" when its alpha is below 1, the alpha
    exactly); "none" in any case is no color."""
    if c is None or isinstance(c, str) and c == "currentColor":
        return _css(c, default)
    if isinstance(c, str) and c.lower() == "none":
        return "none"
    rgba = _to_rgba(c)
    if isinstance(c, str) and not _named_changed(c):  # (a name given another color in the map: its numbers)
        css = _css(c, default)
        if isinstance(css, str) and (css.startswith("#") or css.lower() in _CSS4_COLORS):
            return css
    # (a matplotlib color CSS does not know, "C12" or "TAB:BLUE", a tuple,
    # a (color, alpha) pair, an array: from its numbers)
    v = [0 if x != x else int(float(x) * 255 + 0.5) for x in rgba[:3]]
    a = float(rgba[3])
    if a == a and a < 1:
        return "rgba(%d, %d, %d, %s)" % (v[0], v[1], v[2], ("%.6f" % a).rstrip("0").rstrip(".") or "0")
    return "#%02x%02x%02x" % tuple(v)


def _bar_edges(edgecolor, kw, alpha):
    """The edge options of bars (bar, barh, hist), as matplotlib's: edgecolor= (or ec=), one for all the bars or a
    list of one each, alpha= replacing an edge color's own, as a face color's; linewidth= (or lw=), one width or one
    each, as _scalar_lw and _lw_each read it, in points (SVG units times 100/72), rcParams["patch.linewidth"] if none
    is given"""
    ec = edgecolor if edgecolor is not None else kw.get("ec")
    if hasattr(ec, "tolist") and getattr(ec, "ndim", 0) >= 1:  # (a NumPy array: its rows or names, as a list's)
        ec = ec.tolist()
    if isinstance(ec, list) and not ec:  # (an empty array or list of colors: no edges, as matplotlib's)
        ec = None
    one = lambda c: None if _none_color(c) else _opaque(to_color(c)) if alpha is not None else to_color(c)
    lwv = kw.get("linewidth", kw.get("lw"))
    lw, lws = _scalar_lw(lwv), _lw_each(lwv)
    if lw is None and lws is None:
        lw = _patch_lw()
    out = {"linewidth": None if lw is None else lw * PT, "linewidths": lws and [w * PT for w in lws]}
    if _color_list(ec):
        out["edgecolors"] = [one(c) for c in ec]
    else:
        out["edgecolor"] = one(ec) if ec is not None else None
    return out


def _color_list(c):
    """Whether c is a list of colors, one per bar, rather than one color: a color matplotlib reads whole (a name,
    an RGB(A) tuple, or a (color, alpha) pair such as ("blue", 0.5)) is one"""
    if not isinstance(c, (list, tuple)) or not c:
        return False
    try:
        _to_rgba(c)
        return False
    except (ValueError, TypeError):
        return True


def _lw_once(kw):
    """kw with an iterator of widths read into a list once, so every later reading sees its values; and whether one
    was (its widths cycled over the bars as before, not checked against their number)"""
    out, it = dict(kw), False
    for key in ("linewidth", "lw"):
        v = out.get(key)
        if v is not None and hasattr(v, "__next__"):
            out[key], it = list(v), True
            if not out[key]:  # (an empty or used-up iterator: no width given, the bars drawn as before)
                del out[key]
    return out, it


def _in_data(data, v):
    """matplotlib's data= replacement: a string that names something in data as what it names, else v itself"""
    if isinstance(v, str):
        try:
            return data[v]
        except Exception:
            pass
    return v


def _rgba_rows(c):
    """one color or a sequence of them as a list of RGBA tuples, as matplotlib's to_rgba_array reads them"""
    try:
        return [_to_rgba(c)]
    except (ValueError, TypeError):
        if isinstance(c, str):
            raise ValueError("%r is not a valid color value." % c)
        len(c)  # (a number: its TypeError)
    return [_to_rgba(v) for v in (c.tolist() if hasattr(c, "tolist") else c)]


def _color_spec(css):
    """a color of the cycle, as drawn, as one matplotlib's patches take: an rgba(...) as its tuple"""
    if isinstance(css, str) and css.startswith("rgba("):
        r, g, b, a = [float(t) for t in css[5:-1].split(",")]
        return (r / 255, g / 255, b / 255, a)
    return css


def _style_cycles(kw):
    """a histogram's keywords apart: those every dataset takes, and a function giving the k-th dataset's own, from the
    colors, widths, linestyles and hatches given as sequences, cycled.  Ported from Matplotlib 3.11.1's
    _style_helpers.style_generator (matplotlib License; NOTICE.md)"""
    from matplotlib.patches import _dash_pattern
    same, cycles = {}, {}
    for key, v in kw.items():
        if key not in ("facecolor", "edgecolor", "hatch", "linewidth", "linestyle"):
            same[key] = v
            continue
        color = key in ("facecolor", "edgecolor")
        if color and (v is None or isinstance(v, str) and v.lower() == "none"):
            cycles[key] = [v]
            continue
        if not isinstance(v, str) and hasattr(v, "__len__") and getattr(v, "ndim", 1) and len(v) == 0:
            raise TypeError("%s must not be an empty sequence" % key)
        if color:
            cycles[key] = _rgba_rows(v)
        elif key == "linestyle":
            try:
                cycles[key] = [_dash_pattern(v)]
            except ValueError:
                try:
                    cycles[key] = [_dash_pattern(x) for x in v]
                except ValueError:
                    raise ValueError("Do not know how to convert %r to dashes" % (v,))
        elif not isinstance(v, str) and hasattr(v, "__len__") and getattr(v, "ndim", 1):
            import numpy as np
            cycles[key] = list(np.atleast_1d(v))
        else:
            cycles[key] = [v]
    return same, lambda k: {key: c[k % len(c)] for key, c in cycles.items()}


def _hist_bottom(bottom, nb):
    """hist's bottom= as one height a bin: 0 without one, one number for all, or one each"""
    if bottom is None:
        return [0.0] * nb
    vals = _list(bottom) if hasattr(bottom, "__len__") else [bottom]
    if len(vals) not in (1, nb):
        raise ValueError("operands could not be broadcast together with shapes (%d,) (%d,) " % (nb, len(vals)))
    return vals * nb if len(vals) == 1 and nb != 1 else vals


def _hist_share(rwidth, nb):
    """hist's rwidth= as each bin's share, from 0 to 1: one for all the bins or one each"""
    vals = _list(rwidth) if getattr(rwidth, "ndim", 1) and hasattr(rwidth, "__len__") else [rwidth]
    if len(vals) not in (1, nb):
        raise ValueError("operands could not be broadcast together with shapes (%d,) (%d,) " % (len(vals), nb))
    vals = [0.0 if v < 0 else 1.0 if v > 1 else float(v) for v in vals]
    return vals * nb if len(vals) == 1 else vals


def _none_color(c):
    """Whether c is matplotlib's "none" (any case), alone or in a (color, alpha) pair: no color whatever the alpha,
    alpha= too"""
    if isinstance(c, tuple) and len(c) == 2 and isinstance(c[0], str):
        c = c[0]
    return isinstance(c, str) and c.lower() == "none"


def _opaque(css):
    """A color without its alpha: alpha= replaces a color's, as in matplotlib"""
    if isinstance(css, str):
        if css.startswith("rgba("):
            r, g, b = [int(t) for t in css[5:-1].split(",")[:3]]
            return "#%02x%02x%02x" % (r, g, b)
        if css.startswith("#") and len(css) in (5, 9):
            return css[:len(css) - (1 if len(css) == 5 else 2)]
    return css

_NAMED_SIZES = {"xx-small": 0.579, "x-small": 0.694, "small": 0.833, "medium": 1.0, "large": 1.2, "x-large": 1.44,
                "xx-large": 1.728, "larger": 1.2, "smaller": 0.833}


# (how many times an Axes was the first to share an axis or to be shared: the order _scale_owner goes by)
_JOINED = [0]


def _size_px(v, default_pt):
    """A font size (points, or a name like 'large') in pixels at 100 dpi."""
    base = rcParams.get("font.size", 10)
    if v is None:
        v = default_pt
    if isinstance(v, str):
        v = _NAMED_SIZES.get(v, 1.0) * float(base)
    return float(v) * PT


def _rc_size(key, default):
    return _size_px(rcParams.get(key, default), default)


def _check_title_loc(loc):
    """a title location as matplotlib reads it: lowercased (so 'LEFT' and a numpy string are 'left'; None or a number
    its AttributeError), then one of the three or its ValueError"""
    loc = str(loc.lower())
    if loc not in ("left", "center", "right"):
        raise ValueError("%r is not a valid value for loc. Supported values are 'left', 'center', 'right'" % (loc,))
    return loc

_MARKERS = set(".,ov^<>1234spP*hH+xXDd|_8")
_LINESTYLES = ("--", "-.", "-", ":", " ")


def _parse_fmt(fmt):
    """A format string's color, marker and linestyle (None for one it doesn't give), as matplotlib reads it: a whole
    color ("red", "#ff0000", "0.5"), else at most one of each in any order, anything else its ValueError"""
    color = marker = ls = None
    if not fmt:
        return color, marker, ls
    if fmt not in ("0", "1"):
        try:
            _to_rgba(fmt)
            return fmt, None, None
        except ValueError:
            pass
    bad = lambda why: ValueError("%r is not a valid format string (%s)" % (fmt, why))
    i = 0
    while i < len(fmt):
        c, n = fmt[i], 1
        st = next((v for v in _LINESTYLES if fmt.startswith(v, i)), None)
        if st is not None:
            if ls is not None:
                raise bad("two linestyle symbols")
            ls, n = st, len(st)
        elif c in _MARKERS:
            if marker is not None:
                raise bad("two marker symbols")
            marker = c
        elif c in "bgrcmykw":
            if color is not None:
                raise bad("two color symbols")
            color = c
        elif c == "C":
            while fmt[i + n:i + n + 1] and fmt[i + n] in "0123456789":
                n += 1
            if n == 1:
                raise bad("'C' must be followed by a number")
            color = fmt[i:i + n]
        else:
            raise bad("unrecognized character %r" % c)
        i += n
    if marker is not None and ls is None:
        ls = "None"
    return color, marker, ls


def _fmt_marker(fmt):
    """a format string's marker, 'None' where it gives a line style alone or nothing: no marker then, whatever
    rcParams'"""
    _, marker, ls = _parse_fmt(fmt)
    return "None" if marker is None and (ls is not None or fmt == "") else marker


def _stem_format(fmt):
    """A whole color takes precedence over format symbols, except for the reserved digits 0 and 1."""
    if fmt not in ("0", "1"):
        try:
            return _to_rgba(fmt), None, None
        except ValueError:
            pass

    def invalid(reason):
        raise ValueError(f"{fmt!r} is not a valid format string ({reason})")

    color = marker = style = None
    i = 0
    while i < len(fmt):
        ch = fmt[i]
        if ch in "-: ":
            if style is not None:
                invalid("two linestyle symbols")
            style = fmt[i:i + 2] if fmt[i:i + 2] in ("--", "-.") else ch
            i += len(style)
            continue
        if ch in _MARKERS or ch in "12348":
            if marker is not None:
                invalid("two marker symbols")
            marker = ch
        elif ch in "bgrcmykw":
            if color is not None:
                invalid("two color symbols")
            color = ch
        elif ch == "C":
            cycle = _re.match(r"C[0-9]+", fmt[i:])
            if not cycle:
                invalid("'C' must be followed by a number")
            color = _to_rgba(cycle.group())
            i += len(cycle.group())
            continue
        else:
            invalid(f"unrecognized character {ch!r}")
        i += 1
    if style is None and marker is None:
        style = rcParams["lines.linestyle"]
    return color, marker or "None", style or "None"


def _step_expand(xs, ys, where):
    """the vertices a step line is drawn through: where 'post' each value holds until the next x, 'mid' from halfway
    to the previous x to halfway to the next, else ('pre') each value holds from the previous x"""
    sx, sy = [], []
    n = min(len(xs), len(ys))
    if where == "mid" and n:
        # (matplotlib's pts_to_midstep: the jumps halfway between the x values, the ends the first and last)
        def half(a, b):
            # (a 2-D x's rows halfway, value by value)
            if isinstance(a, (list, tuple)) and isinstance(b, (list, tuple)):
                return [half(p, q) for p, q in zip(a, b)]
            try:
                return (a + b) / 2
            except TypeError:
                return None
        sx, sy = [xs[0]], [ys[0]]
        for i in builtin_range(1, n):
            m = half(xs[i - 1], xs[i])
            sx += [m, m]
            sy += [ys[i - 1], ys[i]]
        return sx + [xs[n - 1]], sy + [ys[n - 1]]
    for i in builtin_range(n):
        if i == 0:
            sx.append(xs[0])
            sy.append(ys[0])
            continue
        if where == "post":
            sx += [xs[i], xs[i]]
            sy += [ys[i - 1], ys[i]]
        else:
            sx += [xs[i - 1], xs[i]]
            sy += [ys[i], ys[i]]
    return sx, sy


def _first_dim_shape(v):
    """the shape matplotlib's plot checks for x or y: the value as a NumPy array, at least 1-D (a scalar is (1,)); a
    sized value NumPy here doesn't read as a sequence (an array.array, a deque, a dict's values or keys, integers past
    2**53) by its length"""
    import numpy as np
    if isinstance(v, np.ndarray):
        return tuple(np.atleast_1d(v).shape)
    try:
        a = np.asarray(v)
    except (TypeError, ValueError, NotImplementedError, OverflowError):
        a = None
    if a is None or (a.ndim == 0 and hasattr(v, "__len__") and not isinstance(v, (str, bytes))):
        return (len(v),) if hasattr(v, "__len__") else (len(_list(v)),)
    return tuple(np.atleast_1d(a).shape)


def _ragged(v):
    """None when NumPy can make a rectangular array of v, else the shape it detected before the inhomogeneous part
    (sequences mixed with other values, None too, or rows of different lengths, at any depth); a 0-d array is a
    value"""
    import numpy as np

    def seq(e):
        return isinstance(e, (list, tuple)) or (isinstance(e, np.ndarray) and e.ndim >= 1)

    memo = {}

    def shape(e, seen=()):
        # (the shape, and whether it is whole; a sequence holding itself is ragged; one shared by several rows is
        # looked at once)
        if not seq(e):
            return (), True
        if isinstance(e, np.ndarray) and e.dtype != object:
            return tuple(e.shape), True
        if id(e) in seen:
            return (), False
        if id(e) in memo:
            return memo[id(e)]
        memo[id(e)] = r = _shape_of(e, [shape(t, seen + (id(e),)) for t in e])
        return r

    def _shape_of(e, subs):
        if all(ok for _, ok in subs) and len({s for s, _ in subs}) <= 1:
            return (len(subs),) + (subs[0][0] if subs else ()), True
        common = subs[0][0]
        for s, _ in subs[1:]:
            k = 0
            while k < min(len(common), len(s)) and common[k] == s[k]:
                k += 1
            common = common[:k]
        return (len(subs),) + common, False

    if not isinstance(v, np.ndarray) and hasattr(v, "__array__"):
        # (an array-like NumPy reads through __array__, as matplotlib's asarray does)
        try:
            v = np.asarray(v)
        except (TypeError, ValueError):
            pass
    if not seq(v):
        return None
    s, ok = shape(v)
    return None if ok else s


def _step_vertex(v):
    """a step line's vertex as plot draws it: a float, None for a missing or non-finite value, else as given"""
    if v is None:
        return None
    import datetime as _dt
    if isinstance(v, _dt.date):
        # (a date kept as given, as a plain date is (no float()): a subclass is never placed at its own float())
        return v
    try:
        f = float(v)
    except (TypeError, ValueError):
        return v
    return f if math.isfinite(f) else None


def _column(rows, j):
    """column j of a 2-D array given as rows (a one-column array's only column): floats where every value of the
    array is a number, as NumPy makes a float array of it, else the values as given, as its object array"""
    import numpy as np
    numeric = all(isinstance(v, (int, float, np.number)) for r in rows for v in r)
    # (an array of integers only: an integer array, its values kept (2**53 + 1), as NumPy's)
    ints = numeric and all(isinstance(v, (int, np.integer)) and not isinstance(v, bool) for r in rows for v in r)
    return [v if ints else float(v) if numeric else v for v in (r[j if len(r) > 1 else 0] for r in rows)]


def _plot_shape(v):
    """the shape matplotlib's plot reads for x or y: NumPy's, else for a plain list of rows NumPy here reads only by
    its length (integers past 2**53) the number of rows and of the first row's values (an array-like is NumPy's)"""
    s = _first_dim_shape(v)
    if len(s) == 1 and isinstance(v, (list, tuple)) and not hasattr(v, "__array__") and not hasattr(v, "tolist") \
            and v and isinstance(v[0], (list, tuple)):
        s = (len(v), len(v[0]))
    return s


def _plot_lines(sx, sy):
    """how many lines plot makes of an x and a y of shapes sx and sy: one per column, none for no columns"""
    ncx, ncy = (sx[1] if len(sx) > 1 else 1), (sy[1] if len(sy) > 1 else 1)
    return max(ncx, ncy) if ncx and ncy else 0


def _plot_data(v):
    """plot's x or y as NumPy reads it: a dict, a read-only view of one or a set is one object, never its keys or
    members (float()'s TypeError as a coordinate, never a line through them; a dict isn't indexed, so a defaultdict
    gains no key); a dict's view, a deque, a range or another sequence is its items, one of sequences their rows"""
    import types
    if isinstance(v, (dict, types.MappingProxyType, set, frozenset)):
        return [v]

    def sequence(t):
        return issubclass(t, _Sequence) and not issubclass(t, (str, bytes, bytearray, memoryview, list, tuple)) \
            and not hasattr(t, "tolist") and not hasattr(t, "__array__")

    if sequence(type(v)) or isinstance(v, _MappingView):
        v = list(v)
    if isinstance(v, (list, tuple)):
        rows = tuple(t for t in {type(t) for t in v} if sequence(t))
        if rows:
            v = [list(t) if isinstance(t, rows) else t for t in v]
    return v


def _rows(v):
    """plot's x or y with each row that is a NumPy array of one or more dimensions as a list (a list of NumPy rows is
    a 2-D array to NumPy); anything else as it is"""
    if isinstance(v, (list, tuple)) and any(getattr(t, "ndim", 0) >= 1 and hasattr(t, "tolist") for t in v):
        return [t.tolist() if getattr(t, "ndim", 0) >= 1 and hasattr(t, "tolist") else t for t in v]
    return v


def _plot_groups(args):
    """plot's positional arguments as (x, y, fmt) groups, x None when not given, as matplotlib's _process_plot_var_args
    reads them; and the indices of the groups whose x was given as None"""
    args, groups, none_x = list(args), [], set()
    while args:
        a = args.pop(0)
        if args and not isinstance(args[0], str):
            x, y = a, args.pop(0)
            if x is None:
                # (an x given as None: matplotlib's ValueError, not the indices)
                none_x.add(len(groups))
        else:
            x, y = None, a
        # (no format string is None: an empty one gives no marker, whatever rcParams')
        fmt = args.pop(0) if args and isinstance(args[0], str) else None
        groups.append((None if x is None else _rows(_plot_data(x)), _rows(_plot_data(y)), fmt))
    return groups, none_x


def _given_rows(v):
    """v as matplotlib keeps it, NumPy's array of it as Python values (integers past 2**53 kept where all are
    integers, floats where any is one, an object array's values as given; rows kept as lists): what step reads back"""
    import numpy as np
    if v is None:
        return None
    if hasattr(v, "tolist"):  # (an array already: its values)
        out = v.tolist()
        return out if isinstance(out, list) else [out]
    if isinstance(v, (int, float)) or not hasattr(v, "__iter__") or isinstance(v, str):
        return [v]
    rows = [list(t) if isinstance(t, (tuple, list)) else t for t in v]
    flat = [u for r in rows for u in (r if isinstance(r, list) else [r])]
    num = lambda u: isinstance(u, (int, float, np.number)) and not isinstance(u, (bool, np.bool_))
    # (as NumPy types the array: integers only an integer array, any float a float array, else an object array, its
    # values as given)
    if flat and all(num(u) for u in flat) and any(isinstance(u, (float, np.floating)) for u in flat):
        conv = float
    elif flat and all(num(u) for u in flat):
        lo, hi = min(int(u) for u in flat), max(int(u) for u in flat)
        if -2 ** 63 <= lo and hi < 2 ** 63:
            conv = int  # (an int64 array)
        elif -2 ** 63 <= lo and hi < 2 ** 64:
            conv = float  # (past int64 (uint64, or signed too): read back as floats, as matplotlib's step line)
        else:
            return rows  # (past 64 bits: an object array, the values as given)
    else:
        return rows
    return [[conv(u) for u in r] if isinstance(r, list) else conv(r) for r in rows]


def _markevery_indices(n, every):
    """the indices of n points markevery keeps, as matplotlib's _mark_every_path: None all; an integer N (True
    too) every Nth from the first, (start, N) from start, a slice; anything else iterable NumPy's fancy index,
    ValueError where it isn't one. A fraction of the line's length (a float) is not supported."""
    import numbers
    import numpy as np
    idx = np.arange(n)
    if every is None:
        return idx.tolist()
    if isinstance(every, numbers.Integral):
        every = (0, every)
    elif isinstance(every, numbers.Real):
        every = (0.0, every)
    if isinstance(every, tuple):
        if len(every) != 2:
            raise ValueError("`markevery` is a tuple but its len is not 2; markevery=%s" % (every,))
        start, step = every
        if isinstance(step, numbers.Integral):
            if not isinstance(start, numbers.Integral):
                raise ValueError("`markevery` is a tuple with len 2 and second element is an int, but the first "
                                 "element is not an int; markevery=%s" % (every,))
            return idx[slice(start, None, step)].tolist()
        if isinstance(step, numbers.Real):
            raise NotImplementedError("markevery=%r: a fraction of the line's length is not supported by "
                                      "Sagebrush's matplotlib" % (every,))
        raise ValueError("markevery=%r is a tuple with len 2, but its second element is not an int or a float"
                         % (every,))
    if isinstance(every, slice):
        return idx[every].tolist()
    if np.iterable(every):
        try:
            # (a range, a fancy index to NumPy, as a list here)
            return np.atleast_1d(idx[list(every) if isinstance(every, range) else every]).tolist()
        except Exception as err:  # (IndexError, ValueError; this numpy's refusals of what it can't index with too)
            raise ValueError("markevery=%r is iterable but not a valid numpy fancy index" % (every,)) from err
    raise ValueError("markevery=%r is not a recognized value" % (every,))


def _markevery_pick(p, xs, ys):
    """the marker positions a line's markevery keeps; a markevery its points can't take raises when the line's
    markers are drawn, as matplotlib's (a line without markers draws)"""
    p.options.pop("later", None)
    n = min(len(xs), len(ys))
    if not n:  # (no points: no markers to pick, nothing refused, as matplotlib draws none)
        return [], []
    try:
        keep = _markevery_indices(n, getattr(p, "_markevery", None))
    except ValueError as e:
        p.options["later"] = (ValueError, str(e))
        return [], []
    return [xs[i] for i in keep], [ys[i] for i in keep]


def _list(v, keep_none=False):
    """v as a list of floats (its rows kept as lists); keep_none keeps a None in it (plot's coordinates, a gap)"""
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return [v]
    tolist = getattr(v, "tolist", None)
    if tolist is not None:
        _object_elements(v)
        v = tolist()
        if not isinstance(v, list):
            # (a 0-d array: its one value)
            v = [v]
    return [t if isinstance(t, (list, tuple)) or (keep_none and t is None) else _one_float(t) for t in v]


def _object_elements(v):
    # (an object array's elements as NumPy's cast to float takes them, float() of each, in order: an array of one
    # or more dimensions among them, of one element too, is NumPy's 'setting an array element with a sequence', a
    # Python complex float()'s TypeError; a 0-d array, or a NumPy complex scalar (its real part, with its
    # ComplexWarning), is converted)
    if getattr(getattr(v, "dtype", None), "kind", None) != "O":
        return
    import numpy as np
    for t in v.ravel().tolist():
        if isinstance(t, np.ndarray) and t.ndim:
            raise ValueError("setting an array element with a sequence.")
        if type(t) is complex:
            raise TypeError("float() argument must be a string or a real number, not 'complex'")


def _one_float(t):
    # (a value as Matplotlib's asarray(..., float) takes it: a one-element NumPy array (only an ndarray: another
    # object, one with ndim and size attributes, or one whose size raises, is an element of an object array there,
    # which float() converts, never asked its size) as its one value, NumPy 2.5's float() refusing an array not
    # 0-d; a complex value as its real part, with NumPy's ComplexWarning for the cast)
    if type(t) is float:
        return t
    import datetime as _dt
    if isinstance(t, _dt.date):
        # (a date refused, never processed as its own float() (a subclass's __float__): matplotlib converts it on a
        # date axis (days since rcParams['date.epoch'], with date ticks and labels), which Sagebrush doesn't have yet)
        raise NotImplementedError("dates as coordinates (matplotlib's date axes, matplotlib.dates) are not supported by "
                                  "Sagebrush's matplotlib yet")
    np = _sys.modules.get("numpy")
    if np is not None and isinstance(t, np.ndarray) and t.ndim and t.size == 1:
        t = t.reshape(-1)[0]
    if type(t) is complex:
        import warnings
        import numpy
        warnings.warn("Casting complex values to real discards the imaginary part", numpy.exceptions.ComplexWarning,
                      stacklevel=3)
        return t.real
    return float(t)


def _elem_float(v):
    """float() of a value as matplotlib's float arrays take it: a one-element NumPy array (a row of a column array) as
    its one value, since NumPy 2.5's float() refuses an array that isn't 0-d; anything else float() itself"""
    np = _sys.modules.get("numpy")
    if np is not None and isinstance(v, np.ndarray) and v.ndim and v.size == 1:
        v = v.reshape(-1)[0]
    return float(v)


def _scatter_column_refused(v, flat):
    """a column (2-D) x or y with a value that isn't finite, refused as master refuses columns (float()'s TypeError):
    raveled, its row would be an unmasked point where Matplotlib masks it ([None, None] from get_offsets), so it is
    refused rather than drawn wrong (#12708's decision, finding 10); a column of finite values is raveled, as
    Matplotlib's"""
    np = _sys.modules.get("numpy")
    nested = (np is not None and isinstance(v, np.ndarray) and v.ndim > 1) or (
        isinstance(v, (list, tuple)) and any(isinstance(t, (list, tuple)) or getattr(t, "ndim", 0) > 0 for t in v))
    if not nested:
        return
    for t in flat:
        try:
            finite = math.isfinite(float(t))
        except (TypeError, ValueError):
            finite = True
        if not finite:
            raise TypeError("float() argument must be a string or a real number, not 'list'")


def _scatter_size(v):
    """v's size as scatter's np.ma.ravel(v).size: an array's, a number's 1, a flat list's length; None where
    unknown here (a list of rows or arrays, another object), which no size check refuses"""
    np = _sys.modules.get("numpy")
    if np is not None and isinstance(v, np.ndarray):
        return v.size
    if isinstance(v, (int, float)):
        return 1
    if isinstance(v, (list, tuple)) and not any(isinstance(t, (list, tuple)) or hasattr(t, "__len__") or hasattr(t, "ndim") for t in v):
        return len(v)
    return None


def _finite_or_none(f):
    return f if math.isfinite(f) else None


def _raveled(v):
    """v, when it has rows (nested sequences or arrays, any depth), as numpy's ravel of it (a ragged one refused with
    numpy's ValueError, as matplotlib's scatter refuses it); else v itself"""
    if getattr(v, "ndim", 1) > 1 or (isinstance(v, (list, tuple)) and
                                     any(isinstance(t, (list, tuple)) or getattr(t, "ndim", 0) > 0 for t in v)):
        import numpy as np
        return np.asarray(v).ravel()
    return v


def _scatter_flat(v):
    """v as a flat list of floats, its rows (any depth) in order, as numpy's ravel (scatter's x, y and s)"""
    return _list(_raveled(v))


def _given_values(v):
    """a line setter's values as given (a NumPy array's as Python's), for its getter, as matplotlib keeps them"""
    if isinstance(v, (int, float)):
        return [v]
    tolist = getattr(v, "tolist", None)
    if tolist is not None:
        _object_elements(v)
        v = tolist()
        if not isinstance(v, list):
            return [v]
    return list(v)


def _flat(vs):
    """a line's values flattened, as matplotlib's recache ravels them: a column or row array's (2-D) values in order"""
    out = []
    for v in vs:
        if isinstance(v, (list, tuple)):
            out += _flat(v)
        else:
            out.append(v)
    return out


def _nested(vs):
    return any(isinstance(v, (list, tuple)) for v in vs)


def _homogeneous(vs):
    """NumPy's error for values given as nested sequences that aren't an array's (rows of different lengths, a value
    beside a row), as matplotlib's recache converts them"""
    shape, level = [], [vs]
    while level and all(isinstance(v, (list, tuple)) for v in level):
        if len({len(v) for v in level}) > 1:
            break
        shape.append(len(level[0]))
        level = [t for v in level for t in v]
    else:
        if not any(isinstance(v, (list, tuple)) for v in level):
            return
    raise ValueError("setting an array element with a sequence. The requested array has an inhomogeneous shape after "
                     "%d dimensions. The detected shape was %r + inhomogeneous part." % (len(shape), tuple(shape)))


def _broadcast(nx, ny):
    """NumPy's error for x and y of lengths that don't broadcast, as matplotlib's recache"""
    if nx != ny and nx != 1 and ny != 1:
        raise ValueError("shape mismatch: objects cannot be broadcast to a single shape.  Mismatch is between "
                         "arg 0 with shape (%d,) and arg 1 with shape (%d,)." % (nx, ny))


def _given_data(given, drawn):
    """a line's coordinates as given, as floats (a NaN or an infinity kept); the drawn ones where any is not a
    number (a column of lists), as before"""
    if all(v is None or (isinstance(v, (int, float)) and not isinstance(v, bool)) for v in given):
        return [None if v is None else float(v) for v in given]
    return list(drawn)


_NO_Y = object()  # (Line2D's ydata not given)


class Line2D:
    """matplotlib.lines.Line2D: what plot returns, or one made directly, Line2D(xdata, ydata, **props), as a legend
    handle (legend(handles=[...])); color, linestyle, linewidth, marker, markersize, markerfacecolor,
    markeredgecolor, markeredgewidth, alpha and label as matplotlib's, other properties refused by name."""

    __module__ = "matplotlib.lines"  # (matplotlib's: the class plot's lines are, matplotlib.lines.Line2D)

    def __init__(self, xdata, ydata=_NO_Y, **kw):
        if isinstance(xdata, _Primitive) and ydata is _NO_Y and not kw:
            self._prim = xdata  # (a line drawn here: plot's, axhline's...)
            return
        if ydata is _NO_Y:
            raise TypeError("Line2D.__init__() missing 1 required positional argument: 'ydata'")
        self._prim = _proxy_line(xdata, ydata, kw)

    def set_label(self, s):
        if hasattr(self._prim, "_style_spec"):
            self._prim._style_spec["label_set"] = True
        o = self._prim.options
        o["label_given"] = None if s is None else str(s)
        o["label"] = None if s is None or str(s).startswith("_") else str(s)

    def get_label(self):
        # (none given when the line was made, or an empty one: matplotlib's '_child<n>', n the artists the Axes held
        # when it was added; a label set since, None too, as set)
        o = self._prim.options
        given = o.get("label_given", o.get("label"))
        sp = self._spec()
        if not sp.get("label_set") and given in (None, "") and "child_label" in sp:
            return sp["child_label"]
        return given

    def set_color(self, c):
        o = self._prim.options
        o["color_given"] = to_color(c)
        o["color"] = _opaque(o["color_given"]) if o.get("alpha") is not None else o["color_given"]
        self._spec()["color"] = c

    def _spec(self):
        # (the style as given, matplotlib's getters read back: plot records it; a line made otherwise has the defaults)
        p = self._prim
        if not hasattr(p, "_style_spec"):
            p._style_spec = {}
        return p._style_spec

    def get_color(self):
        """the color as given (a name, a hex string, a tuple, 'C3'), or the cycle's color it took, as matplotlib's"""
        sp = self._spec()
        return sp["color"] if "color" in sp else self._prim.options.get("color_given", self._prim.options.get("color"))

    def get_linestyle(self):
        """'-', '--', '-.', ':' or 'None' (no line), long names as their short ones, as matplotlib's"""
        return self._spec().get("linestyle", "-")

    def get_marker(self):
        return self._spec().get("marker", "None")

    def get_linewidth(self):
        sp = self._spec()
        return float(sp["linewidth"]) if "linewidth" in sp else float(rcParams["lines.linewidth"])

    def get_markersize(self):
        sp = self._spec()
        return float(sp["markersize"]) if "markersize" in sp else float(rcParams["lines.markersize"])

    def get_alpha(self):
        return self._prim.options.get("alpha")

    def get_markerfacecolor(self):
        """the marker's face color as given, else the line's color, as matplotlib's"""
        sp = self._spec()
        return sp["markerfacecolor"] if sp.get("markerfacecolor") is not None else self.get_color()

    def get_markeredgecolor(self):
        """the marker's edge color as given, else the line's color, as matplotlib's"""
        sp = self._spec()
        return sp["markeredgecolor"] if sp.get("markeredgecolor") is not None else self.get_color()

    def get_markeredgewidth(self):
        sp = self._spec()
        return sp["markeredgewidth"] if sp.get("markeredgewidth") is not None else float(rcParams["lines.markeredgewidth"])

    get_c, get_ls, get_lw, get_ms = get_color, get_linestyle, get_linewidth, get_markersize
    get_mfc, get_mec, get_mew = get_markerfacecolor, get_markeredgecolor, get_markeredgewidth

    def get_xdata(self, orig=True):
        # (the coordinates as given, a NaN or an infinity kept, as matplotlib's: set_xdata's, else the plotted ones;
        # the drawn ones skip them. orig=False: matplotlib's processed data, x and y as floats broadcast together)
        if orig:
            p = self._prim
            if hasattr(p, "_xgiven"):
                # (set_xdata's values as given: Decimals, Fractions, integers and booleans too; a step line's
                # data as given, its vertices drawn as steps; an array as an array)
                return p._xgiven if hasattr(p._xgiven, "dtype") else list(p._xgiven)
            return _given_data(getattr(p, "_xdata", p.xs), p.xs)
        return self._cached("x")[0]

    def get_ydata(self, orig=True):
        if orig:
            p = self._prim
            if hasattr(p, "_ygiven"):
                return p._ygiven if hasattr(p._ygiven, "dtype") else list(p._ygiven)
            return _given_data(getattr(p, "_ydata", p.ys), p.ys)
        return self._cached("y")[1]

    def _cached(self, axis):
        # (matplotlib's processed data is cached: made when the line is first read or first set, made again only when
        # the coordinate read has been set since; reading x after a new y returns the x cached)
        p = self._prim
        if getattr(p, "_proc", None) is None or axis in getattr(p, "_stale", set()):
            p._proc = self._processed()
            p._stale = set()
        return p._proc

    def _mark_stale(self, axis):
        p = self._prim
        if getattr(p, "_proc", None) is None:
            try:
                p._proc = self._processed()
            except (ValueError, TypeError, NotImplementedError):
                # (none yet: data that can't be processed (shapes that don't broadcast, dates) is processed when read)
                p._proc = None
        p._stale = getattr(p, "_stale", set()) | {axis}

    def _processed(self):
        # (matplotlib's recache: x and y as floats, broadcast against each other (one value repeated), or NumPy's
        # broadcast error)
        xg, yg = self.get_xdata(True), self.get_ydata(True)
        _homogeneous(xg)
        _homogeneous(yg)
        # (a date refused, as _one_float refuses one: never processed as its own float())
        x = [math.nan if v is None else _one_float(v) for v in _flat(xg)]
        y = [math.nan if v is None else _one_float(v) for v in _flat(yg)]
        _broadcast(len(x), len(y))
        if len(x) == 1:
            x = x * len(y)
        elif len(y) == 1:
            y = y * len(x)
        return x, y

    def _check_drawable(self):
        # (a line given rows or columns draws only data matplotlib's recache can convert: rows of different lengths,
        # or x and y that don't broadcast, are its error when drawn, not a line of part of the data)
        p = self._prim
        if not (_nested(getattr(p, "_xgiven", ())) or _nested(getattr(p, "_ygiven", ()))):
            return
        xg, yg = self.get_xdata(True), self.get_ydata(True)
        _homogeneous(xg)
        _homogeneous(yg)
        _broadcast(len(_flat(xg)), len(_flat(yg)))

    def set_data(self, *args):
        x, y = args if len(args) == 2 else args[0]
        self.set_xdata(x)
        self.set_ydata(y)

    def _hold_limits(self):
        # (the Axes' data limits stay those of the data the line was plotted with, as matplotlib's dataLim, which
        # set_xdata and set_ydata don't change: the line's box for autoscaling held as it is now)
        p = self._prim
        if "bbox" not in p.__dict__:
            held = p.bbox()
            p.bbox = lambda held=held: held
            # (and its coordinates as plotted, which a log axis's autoscaling reads)
            p._plotted_xs, p._plotted_ys = list(p.xs), list(p.ys)

    def set_xdata(self, x):
        # (drawn as before; the values as given kept for get_xdata)
        self._mark_stale("x")
        self._hold_limits()
        p = self._prim
        # (the values as given kept first, as matplotlib's, which converts them later; drawn as floats, a missing or
        # non-finite value a gap, as plot draws it; values refused leave the line as it was)
        had, before = "_xgiven" in p.__dict__, p.__dict__.get("_xgiven")
        p._xgiven = _given_values(x)
        try:
            p.xs = [None if v is None else _finite_or_none(_one_float(v)) for v in _flat(p._xgiven)]
        except BaseException:
            if had:
                p._xgiven = before
            else:
                del p._xgiven
            raise
        self._restep()

    def set_ydata(self, y):
        # (drawn as before; the values as given kept for get_ydata)
        self._mark_stale("y")
        self._hold_limits()
        p = self._prim
        # (the values as given kept first, as matplotlib's, which converts them later; drawn as floats, a missing or
        # non-finite value a gap, as plot draws it; values refused leave the line as it was)
        had, before = "_ygiven" in p.__dict__, p.__dict__.get("_ygiven")
        p._ygiven = _given_values(y)
        try:
            p.ys = [None if v is None else _finite_or_none(_one_float(v)) for v in _flat(p._ygiven)]
        except BaseException:
            if had:
                p._ygiven = before
            else:
                del p._ygiven
            raise
        self._restep()

    def _restep(self):
        # (a step line draws its data as steps again, as matplotlib's drawstyle does)
        p = self._prim
        where = getattr(p, "_step_where", None)
        if where is not None and hasattr(p, "_xgiven") and hasattr(p, "_ygiven"):
            # (the steps of the values as drawn: numbers as floats (a Decimal's midpoint too), others as given)
            sx, sy = _step_expand([_step_vertex(v) for v in _flat(p._xgiven)], [_step_vertex(v) for v in _flat(p._ygiven)], where)
            # (as plot draws them: floats, a non-finite value (a Decimal's too) a gap, out of the limits; a value that
            # isn't a number (a date) as given; its markers at the data points)
            p.xs, p.ys = ([_step_vertex(v) for v in s] for s in (sx, sy))
            p.marker_xs, p.marker_ys = _markevery_pick(p, [_step_vertex(v) for v in _flat(p._xgiven)],
                                                       [_step_vertex(v) for v in _flat(p._ygiven)])

    def get_visible(self):
        return not self._prim.options.get("hidden", False)

    def set_visible(self, b):
        self._prim.options["hidden"] = not b

    def set_alpha(self, a):
        # (the alpha replaces the color's while it is set, as matplotlib's;
        # the color as given is kept for set_alpha(None))
        o = self._prim.options
        given = o.setdefault("color_given", o.get("color"))
        o["alpha"] = a
        o["color"] = _opaque(given) if a is not None else given

    def set_linewidth(self, w):
        self._prim.options["thickness"] = w * PT
        self._spec()["linewidth"] = w

    def __repr__(self):
        return "<matplotlib.lines.Line2D object at 0x%x>" % (id(self) & 0xffffffffffff)


class _AxLine2D(Line2D):
    """What axhline and axvline return: its data is matplotlib's, the line's
    ends in axes fractions along the panel and its value along the other axis."""

    def get_xdata(self, orig=True):
        p = self._prim
        return [p.value, p.value] if p.vertical else list(p.span)

    def get_ydata(self, orig=True):
        p = self._prim
        return list(p.span) if p.vertical else [p.value, p.value]

    def set_data(self, *args):
        raise NotImplementedError("set_data of an axhline or axvline is not supported by sagebrush's matplotlib")

    set_xdata = set_ydata = set_data


# (its type's name matplotlib's: axhline's line and its legend handle are Line2D objects)
_AxLine2D.__name__ = _AxLine2D.__qualname__ = "Line2D"


class _StemContainer(tuple):
    def __new__(cls, markerline, stemlines, baseline):
        self = tuple.__new__(cls, (markerline, stemlines, baseline))
        self.markerline, self.stemlines, self.baseline = self
        self._prim = markerline._prim
        self._prim.options["legend_role"] = "both"
        return self

    def get_label(self):
        return self._prim.options.get("stem_label")

    def set_label(self, label):
        self._prim.options["stem_label"] = None if label is None else str(label)


_StemContainer.__name__ = _StemContainer.__qualname__ = "StemContainer"


class _LineCollection:
    """What hlines and vlines return, as matplotlib's LineCollection: each segment drawn as a line (one with a
    nonfinite end empty), the first (an undrawn one when there are none) carrying the legend entry."""

    def __init__(self, prims, n, label):
        self._prims, self._n, self._label = prims, n, label
        self.axes = None
        self._c, self._alpha, self._lw, self._ls, self._visible = rcParams["lines.color"], None, None, ["solid"], True
        self._mapped_colors = None
        self._colorbars = []

    def _color_rows(self):
        # Mapped colors already include alpha, including the colormap's transparent bad color.
        if self._mapped_colors is not None:
            return self._mapped_colors.tolist()
        return _rgba_array(self._c, self._alpha)

    def _paint(self):
        # (each segment the colors, widths and styles in turn; a named dash pattern rcParams', scaled by the width;
        # butt caps, as matplotlib's collections)
        rows, lws = self._color_rows(), self.get_linewidth()
        for i, p in enumerate(self._prims):
            css, a = _rgba_css(rows[i % len(rows)]) if rows else ("none", 0.0)
            lw, ls = float(lws[i % len(lws)]) * PT if len(lws) else 0.0, self._ls[i % len(self._ls)]
            if _is_dash_pattern(ls):
                p.options.update(color=css, alpha=a if a < 1 else None, thickness=lw, hidden=not self._visible or i >= self._n,
                                 cap="butt", dash=_dash((float(ls[0] or 0), [float(x) for x in ls[1]]), lw) if ls[1] else None)
                continue
            ls = _LS_LONG.get(ls, ls)
            p.options.update(color=css, alpha=a if a < 1 else None, thickness=lw, hidden=not self._visible or i >= self._n, cap="butt",
                             dash=_dash((0, rcParams["lines.%s_pattern" % ls]), lw) if ls in _LS_LONG.values() else None)

    def get_segments(self):
        import numpy as np
        return [np.array(list(zip(p._xdata, p._ydata)), dtype=float).reshape(-1, 2) for p in self._prims[:self._n]]

    def get_colors(self):
        import numpy as np
        return np.array(self._color_rows(), dtype=float).reshape(-1, 4)

    get_color = get_edgecolor = get_colors

    def set_color(self, c):
        _rgba_array(c)
        self._explicit_color = True
        self._mapped_colors = None
        self._c = c
        self._paint()

    set_colors = set_edgecolor = set_edgecolors = set_ec = set_color

    def get_alpha(self):
        return self._alpha

    def set_alpha(self, a):
        import numpy as np
        a = _alpha_checked(a)
        # Matplotlib compares a scalar with the previous alpha (ambiguous for a multi-element array).
        if isinstance(self._alpha, np.ndarray) and self._alpha.size > 1 and not isinstance(a, np.ndarray):
            raise ValueError("The truth value of an array with more than one element is ambiguous. Use a.any() or a.all()")
        self._alpha = a
        self._mapped_colors = None
        self._paint()

    def get_linewidth(self):
        # (None rcParams'; broadcast with the styles as matplotlib's _bcast_lwls, a list when their counts differ)
        import numpy as np
        lw, n = np.atleast_1d(rcParams["lines.linewidth"] if self._lw is None else self._lw), len(self._ls)
        return lw if len(lw) == n else list(lw) * (n // math.gcd(n, len(lw)))

    get_linewidths = get_linewidth

    def set_linewidth(self, w):
        import numpy as np
        np.atleast_1d(w).astype(float)
        self._lw = w
        self._paint()

    set_linewidths = set_lw = set_linewidth

    def set_linestyle(self, ls):
        # (matplotlib's names and short forms, each checked; 'None' solid, as a collection's; a dash pattern
        # (offset, (on, off, ...)) in points, scaled by the width)
        v = [ls] if isinstance(ls, str) or _is_dash_pattern(ls) else list(ls)
        for s in v:
            if _is_dash_pattern(s):
                continue
            if not isinstance(s, str):
                raise ValueError("Do not know how to convert %r to dashes" % (ls,))
            if s not in DASHES and s not in ("none", " "):
                raise ValueError("Do not know how to convert %r to dashes" % (ls,))
        self._ls = v or ["solid"]
        self._paint()

    set_linestyles = set_ls = set_dashes = set_linestyle

    def get_label(self):
        return self._label

    def set_label(self, s):
        self._label = None if s is None else str(s)
        Line2D(self._prims[0]).set_label(s)

    def get_visible(self):
        return self._visible

    def set_visible(self, b):
        self._visible = bool(b)
        self._paint()

    def set_clip_on(self, b):
        for p in self._prims:
            p.options["clip"] = bool(b)

    def set_zorder(self, z):
        # (drawn by it among the Axes' artists, as matplotlib's: _graphics._z_order; None the Artist class's 0)
        self._z = 0 if z is None else z
        for p in self._prims:
            p.options["zorder"] = self._z

    def get_zorder(self):
        return getattr(self, "_z", 2)

    def set_cmap(self, cmap):
        # (a name looked up now, as matplotlib's: an unknown one its ValueError)
        if isinstance(cmap, str):
            try:
                cmap = get_cmap(cmap)
            except ValueError as e:
                raise ValueError(str(e).replace("is not a valid value for name", "is not a valid value for cmap")) from None
        self._cmap = cmap

    def get_cmap(self):
        return getattr(self, "_cmap", None)

    def set_clim(self, vmin=None, vmax=None):
        # (a limit not given keeps the one set before, as matplotlib's norm)
        if vmax is None and vmin is not None and hasattr(vmin, "__len__") and len(vmin) == 2:
            vmin, vmax = vmin
        old = getattr(self, "_clim", (None, None))
        self._set_clim(tuple(o if v is None else float(v) for v, o in zip((vmin, vmax), old)))

    def _set_clim(self, limits, *, colorbar=False):
        if colorbar or self._colorbars:
            # A colorbar widens a constant range on the collection itself, also after autoscale().
            from _graphics import _mpl_nonsingular
            limits = (0.0, 1.0) if None in limits else _mpl_nonsingular(*limits, 0.1)
        self._clim = limits
        for cb in self._colorbars:
            cb._update_limits(*limits)

    def get_clim(self):
        return getattr(self, "_clim", (None, None))

    def __repr__(self):
        return "<matplotlib.collections.LineCollection object at 0x%x>" % (id(self) & 0xffffffffffff)


# (matplotlib's class name, which pyplot itself does not export)
_LineCollection.__name__ = _LineCollection.__qualname__ = "LineCollection"
_LS_LONG = {"--": "dashed", ":": "dotted", "-.": "dashdot"}
# LineCollection's properties (matplotlib's Collection.set): those that change nothing drawn here, and the rest, which
# are not supported unless a setter above takes them
_LC_PROPS = {"agg_filter", "alpha", "animated", "antialiased", "aa", "antialiaseds", "array", "capstyle", "clim",
             "clip_box", "clip_on", "clip_path", "cmap", "color", "colors", "edgecolor", "edgecolors", "ec", "facecolor",
             "facecolors", "fc", "figure", "gapcolor", "gid", "hatch", "hatch_linewidth", "hatchcolor", "in_layout",
             "joinstyle", "label", "linestyle", "linestyles", "ls", "dashes", "linewidth", "linewidths", "lw",
             "mouseover", "norm", "offset_transform", "transOffset", "offsets", "path_effects", "paths", "picker",
             "pickradius", "rasterized", "segments", "sketch_params", "snap", "transform", "url", "urls", "verts",
             "visible", "zorder"}
_LC_INERT = {"animated", "antialiased", "aa", "antialiaseds", "gid", "in_layout", "mouseover", "picker", "pickradius",
             "rasterized", "snap", "url"}


def _flat_floats(v):
    import numpy as np
    return [float(t) for t in np.ravel(np.asarray(v, dtype=float))]


# Line2D's properties (matplotlib.lines.Line2D.set): those a line drawn here
# takes, and the rest, which are not supported
_LINE2D_PROPS = {"agg_filter", "alpha", "animated", "antialiased", "aa", "clip_box", "clip_on", "clip_path", "color", "c",
                 "dash_capstyle", "dash_joinstyle", "dashes", "data", "drawstyle", "ds", "figure", "fillstyle", "gapcolor",
                 "gid", "in_layout", "label", "linestyle", "ls", "linewidth", "lw", "marker", "markeredgecolor", "mec",
                 "markeredgewidth", "mew", "markerfacecolor", "mfc", "markerfacecoloralt", "mfcalt", "markersize", "ms",
                 "markevery", "mouseover", "path_effects", "picker", "pickradius", "rasterized", "sketch_params", "snap",
                 "solid_capstyle", "solid_joinstyle", "transform", "url", "visible", "xdata", "ydata", "zorder"}
_LINE_ALIASES = {"c": "color", "ls": "linestyle", "lw": "linewidth"}


# (the Line2D properties a Line2D made directly takes, as matplotlib's keywords and their aliases (an alias wins
# over its long name, given in either order, as matplotlib's); the rest of _LINE2D_PROPS refused by name, an
# unknown keyword matplotlib's AttributeError)
_PROXY_ALIASES = {"c": "color", "ls": "linestyle", "lw": "linewidth", "ms": "markersize", "mfc": "markerfacecolor",
                  "mec": "markeredgecolor", "mew": "markeredgewidth"}
_PROXY_PROPS = {"color", "linestyle", "linewidth", "marker", "markersize", "markerfacecolor", "markeredgecolor",
                "markeredgewidth", "alpha", "label"}
# (the markers a swatch draws as matplotlib's; the rest of matplotlib's marker styles refused by name, anything else
# matplotlib's ValueError)
_PROXY_MARKERS = {",", "o", ".", "s", "_", "|", "+", "x", "^", "v", "<", ">", "D", "d", "*"}
_MPL_MARKERS = _PROXY_MARKERS | {"1", "2", "3", "4", "8", "p", "P", "h", "H", "X"}
_NO_MARKER = (None, "", " ", "None", "none")


def _resolved_color(c):
    """a color as matplotlib reads it now: 'C<n>' from the current color cycle, others as given"""
    import re as _re
    if isinstance(c, str) and _re.fullmatch(r"C\d+", c):
        return to_color(_to_rgba(c))
    return to_color(c)


def _proxy_marker(m):
    if m in _NO_MARKER:
        return m
    if isinstance(m, str) and m in _PROXY_MARKERS:
        return m
    if (isinstance(m, str) and (m in _MPL_MARKERS or (len(m) > 1 and m.startswith("$") and m.endswith("$")))) \
            or (isinstance(m, int) and not isinstance(m, bool) and 0 <= m <= 11) or not isinstance(m, (str, int)):
        raise NotImplementedError("Line2D(marker=%r) is not supported by sagebrush's matplotlib" % (m,))
    raise ValueError("Unrecognized marker style %r" % (m,))


def _proxy_line(xdata, ydata, kw):
    """the primitive of a Line2D made directly (not added to an Axes, as a legend handle): a line, or markers alone
    for linestyle 'None', styled as matplotlib's Line2D: color rcParams' lines.color ('C0'), its line style,
    width, marker, marker size and marker face and edge (rcParams' lines.markerfacecolor and markeredgecolor,
    'auto' the line's color), label '' unless given"""
    from numbers import Real
    import numpy as np
    long, short = {}, {}
    for k, v in kw.items():
        if k not in _LINE2D_PROPS and k not in _PROXY_ALIASES:
            raise AttributeError("Line2D.set() got an unexpected keyword argument '%s'" % k)
        name = _PROXY_ALIASES.get(k, k)
        if name not in _PROXY_PROPS:
            raise NotImplementedError("Line2D(%s=...) is not supported by sagebrush's matplotlib" % k)
        (short if k in _PROXY_ALIASES else long)[name] = v
    o = {**long, **short}
    for name, d in (("xdata", xdata), ("ydata", ydata)):
        if not np.iterable(d):
            raise RuntimeError("%s must be a sequence" % name)
    xg, yg = list(xdata), list(ydata)
    xs, ys = _list(xdata, keep_none=True), _list(ydata, keep_none=True)
    alpha = o.get("alpha")
    if alpha is not None:
        if not isinstance(alpha, Real):
            raise TypeError("alpha must be numeric or None, not %s" % type(alpha))
        if not 0 <= alpha <= 1:
            raise ValueError("alpha (%s) is outside 0-1 range" % alpha)
    cspec = o.get("color")
    if cspec is None:
        cspec = rcParams["lines.color"]
    color = given = _resolved_color(cspec)
    if alpha is not None:
        color = _opaque(color)
    ls = o.get("linestyle")
    if ls is None:
        ls = rcParams["lines.linestyle"]
    lname = {"solid": "-", "dashed": "--", "dashdot": "-.", "dotted": ":"}
    if isinstance(ls, tuple):
        raise NotImplementedError("dash patterns (%r) are not supported by sagebrush's matplotlib" % (ls,))
    if not isinstance(ls, str):
        raise ValueError("Unrecognized linestyle: %s" % (ls,))
    if ls not in ("None", "none", " ", "") and lname.get(ls, ls) not in DASHES:
        raise ValueError("%r is not a valid value for ls." % ls)
    marker = o.get("marker")
    if marker is None:
        marker = rcParams["lines.marker"]
    marker = _proxy_marker(marker)
    lw = float(o["linewidth"]) if o.get("linewidth") is not None else float(rcParams["lines.linewidth"])
    ms = float(o["markersize"]) if o.get("markersize") is not None else float(rcParams["lines.markersize"])
    mew = float(o["markeredgewidth"]) if o.get("markeredgewidth") is not None else float(rcParams["lines.markeredgewidth"])
    # (the marker's face and edge: as given, else rcParams', 'auto' the line's color, as matplotlib's)
    mfc = o.get("markerfacecolor")
    mfc = rcParams["lines.markerfacecolor"] if mfc is None else mfc
    mec = o.get("markeredgecolor")
    mec = rcParams["lines.markeredgecolor"] if mec is None else mec
    auto = lambda c: isinstance(c, str) and c == "auto"
    label = o.get("label")
    # (an 'auto' face or edge is the line's color as it is when drawn (set_color later too): None here, the edge
    # flagged to be drawn, _graphics._marker_colors)
    opts = {"color": color, "color_given": given, "alpha": alpha, "label_given": "" if label is None else str(label),
            "label": None if label is None or str(label).startswith("_") else str(label),
            "marker_face": None if auto(mfc) else _resolved_color(mfc),
            "marker_edge": None if auto(mec) else _resolved_color(mec), "marker_edge_auto": True,
            "marker_edge_width": mew * PT, "swatch_size": ms * PT / 2}
    has_marker = marker not in _NO_MARKER
    if ls in ("None", "none", " ", ""):
        p = Points(xs, ys, marker=marker if has_marker else "o", size=ms * PT / 2, hidden=not has_marker, **opts)
        p._z_line = 2
    else:
        if has_marker:
            opts["marker"], opts["markersize"] = marker, ms * PT / 2
        p = Line(xs, ys, thickness=lw * PT, linestyle=ls, **opts)
    # (the coordinates as given, an array kept an array, as matplotlib's get_xdata)
    import copy as _copy
    p._xgiven, p._ygiven = _copy.copy(xdata), _copy.copy(ydata)  # (copies, as matplotlib's set_xdata takes them)
    # (the colors as given, read again when a legend takes the line: 'C<n>' from the color cycle then, as
    # matplotlib resolves them when drawn)
    p._proxy_colors = (cspec, None if auto(mfc) else mfc, None if auto(mec) else mec)
    p._style_spec = {"color": cspec, "linestyle": "None" if ls in ("None", "none", " ", "") else lname.get(ls, ls),
                     "marker": marker if has_marker else "None", "linewidth": lw, "markersize": ms,
                     "markerfacecolor": None if auto(mfc) else mfc, "markeredgecolor": None if auto(mec) else mec,
                     "markeredgewidth": o["markeredgewidth"] if o.get("markeredgewidth") is not None else mew}
    return p


def _zed(p, kw, by=0.0):
    """the primitive p at the zorder given in kw (and by over it), if one is: what _graphics._z_order draws it by"""
    z = kw.get("zorder") if kw else None
    if z is not None:
        p.options["zorder"] = float(z) + by
    return p


def _line_props(kw):
    """axhline's keywords (Line2D properties): color, linestyle, linewidth,
    alpha, label and visible; another property is NotImplementedError, and
    an unknown keyword matplotlib's AttributeError."""
    o = {"color": None, "linestyle": "-", "linewidth": rcParams.get("lines.linewidth", 1.5), "alpha": None,
         "label": None, "visible": True, "zorder": None}
    for k, v in kw.items():
        if k not in _LINE2D_PROPS:
            raise AttributeError("Line2D.set() got an unexpected keyword argument '%s'" % k)
        k = _LINE_ALIASES.get(k, k)
        if k not in o:
            raise NotImplementedError("the Line2D property %r is not supported by sagebrush's matplotlib here" % k)
        o[k] = v
    if o["color"] is not None:
        o["color"] = to_color(o["color"])
    ls = o["linestyle"]
    if not isinstance(ls, str):
        raise NotImplementedError("dash patterns (%r) are not supported by sagebrush's matplotlib" % (ls,))
    if ls not in DASHES and ls != "none":
        raise ValueError("%r is not a valid value for ls." % ls)
    if ls in ("None", "none", " ", ""):
        o["visible"] = False  # (no line: nothing is drawn)
    o["linewidth"] = float(o["linewidth"])
    # (label_given is the label as given, which a legend of explicit handles
    # shows; one starting with _ is left out of automatic legends only)
    o["label_given"] = None if o["label"] is None else str(o["label"])
    if o["label"] is not None:
        o["label"] = None if str(o["label"]).startswith("_") else str(o["label"])
    o["visible"] = bool(o["visible"])
    return o


def _default_cmap():
    """the colormap used when none is given: rcParams['image.cmap'], as matplotlib's"""
    return rcParams["image.cmap"]


def _cmap_size(cmap):
    """a colormap's number of colors N: a colormap object's, or matplotlib's for one by name"""
    if hasattr(cmap, "N"):
        return cmap.N
    from _graphics import cmap_size
    return cmap_size(cmap) or 256


def _cmap_object(cmap):
    """a colormap object for a colormap or a name (matplotlib's own colormaps by name)"""
    from matplotlib.cm import _colormaps
    return cmap if isinstance(cmap, _Colormap) else _colormaps[cmap]


def _scatter_c(c, n, mappable=True):
    """(mapped, values) for scatter's c, as matplotlib's _parse_scatter_color_args: numbers as many as the points
    (any shape) are mapped values; else colors, RGBA tuples or names, as many as the points, one, or none (its
    errors otherwise). Not mappable (c taken from facecolors, as matplotlib's when c is None): colors only"""
    import numpy as np
    if _string_array(c):
        # (an array of strings is colors, "0.5" a gray level, never numbers to map, as matplotlib's; a 0-d one is
        # one value, matplotlib's count error for more points)
        c = np.asarray(c.tolist() if hasattr(c, "tolist") else list(c))
        if c.ndim == 0 and n != 1:
            raise ValueError("'c' argument has 1 elements, which is inconsistent with 'x' and 'y' with size %d." % n)
        if c.ndim == 0:
            # (but a 0-d one isn't a sequence: as matplotlib's, its number is the one point's mapped value, and
            # anything else ("none", a name) its error)
            try:
                return True, np.array([float(c.tolist())])
            except (ValueError, TypeError):
                raise ValueError("'c' argument must be a color, a sequence of colors, or a sequence of numbers, not %r"
                                 % (c,)) from None
        c = c.tolist()
    if _color_alpha_pair(c):
        # (one color with its own alpha, matplotlib's (color, alpha); ('none', alpha) no color; a pair nested deeper
        # refused as matplotlib refuses c)
        try:
            return False, [c] * n if _rgba_list(c) else []
        except ValueError as err:
            if "RGBA values should be within 0-1 range" in str(err):
                raise
            raise ValueError("'c' argument must be a color, a sequence of colors, or a sequence of numbers, not %r"
                             % (c,)) from err
    strings = isinstance(c, str) or (isinstance(c, (list, tuple)) and c and isinstance(c[0], str))
    valid, csize = True, None
    if not strings and mappable:
        try:
            arr = np.asarray(c, dtype=float)
        except (ValueError, TypeError):
            arr = None
        if arr is not None:
            csize = arr.size
            if arr.shape in ((1, 4), (1, 3)):
                valid = arr.size == n
            elif arr.size == n:
                return True, arr.ravel()
            else:
                if arr.shape in ((3,), (4,)):
                    import warnings
                    warnings.warn("*c* argument looks like a single numeric RGB or RGBA sequence, which should be avoided "
                                  "as value-mapping will have precedence in case its length matches with *x* & *y*.  Please "
                                  "use the *color* keyword-argument or provide a 2D array with a single row if you intend "
                                  "to specify the same RGB or RGBA value for all points.", UserWarning, stacklevel=4)
                valid = False
    try:
        cols = _rgba_list(c)
    except (TypeError, ValueError) as err:
        if "RGBA values should be within 0-1 range" in str(err):
            raise
        if not valid:
            raise ValueError("'c' argument has %d elements, which is inconsistent with 'x' and 'y' with size %d."
                             % (csize, n)) from err
        raise ValueError("'c' argument must be a color, a sequence of colors, or a sequence of numbers, not %r" % (c,)) from err
    if len(cols) not in (0, 1, n):
        raise ValueError("'c' argument has %d elements, which is inconsistent with 'x' and 'y' with size %d." % (len(cols), n))
    # (the colors as given, names kept ('none' an unfilled marker), checked as RGBA above)
    specs = [c] if isinstance(c, str) else list(c) if strings else cols
    return False, specs * n if len(specs) == 1 else specs


def _color_alpha_pair(c):
    """matplotlib's (color, alpha) tuple: one color with its own alpha"""
    import numbers
    return isinstance(c, tuple) and len(c) == 2 and isinstance(c[1], numbers.Real) and not isinstance(c[0], numbers.Real)


def _pair_rgba(v):
    """a (color, alpha) pair as matplotlib's to_rgba_array reads it when its color is itself a pair (one level: the
    inner color at the outer alpha, a Real) or its alpha a Decimal (no Real number, which its to_rgba still takes,
    checked as a Decimal: NaN its InvalidOperation): one color, a plain (color, float) pair, transparent black
    ("#00000000") for 'none'; anything else, numbers to map too, as given"""
    import numbers
    from decimal import Decimal
    if not (isinstance(v, tuple) and len(v) == 2):
        return v
    col, a = v
    if isinstance(col, tuple) and len(col) == 2 and _pair_color_like(col[0]) and isinstance(
            a, (numbers.Real, Decimal)):
        # (the outer alpha checked as its to_rgba checks it; a Decimal one then makes it a sequence of two, each read
        # as a color: the inner pair (its alpha, then its color), then the Decimal, refused)
        if not 0 <= a <= 1:
            raise ValueError("'alpha' must be between 0 and 1, inclusive")
        if isinstance(a, Decimal):
            if isinstance(col[1], numbers.Real) and not 0 <= col[1] <= 1:
                raise ValueError("'alpha' must be between 0 and 1, inclusive")
            inner = _one_color(col[0])
            _to_rgba(inner if isinstance(inner, str) else inner[:3])  # (its own alpha replaced by the inner one)
            raise ValueError("Invalid RGBA argument: %r" % (a,))
        col = col[0]
    elif _pair_color_like(col) and isinstance(a, Decimal):
        if not 0 <= a <= 1:
            raise ValueError("'alpha' must be between 0 and 1, inclusive")
    else:
        return v
    col = _one_color(col)
    if isinstance(col, str) and col.lower() == "none":
        return "#00000000"
    if not isinstance(col, str):
        col = col[:3]  # (its own alpha replaced by the pair's before any check, as its to_rgba replaces it)
    _rgba_list((col, float(a)))  # (checked as a color now, so that an error quotes the pair as given)
    return (col, float(a))


def _pair_color_like(u):
    """a name, or an RGB(A) sequence of numbers (a 1-D array or a row of one too): never a number, nor a pair"""
    import numbers
    import numpy as np
    if isinstance(u, np.ndarray) and u.dtype.kind in "iuf" and (u.ndim == 1 or u.ndim == 2 and len(u) == 1):
        u = u.ravel().tolist()  # (a row of one, as its to_rgba reshapes it)
    return isinstance(u, str) or (isinstance(u, (tuple, list)) and len(u) in (3, 4)
                                  and all(isinstance(x, numbers.Real) for x in u))


def _one_color(u):
    """a color _pair_color_like takes, an array as a tuple of its numbers"""
    import numpy as np
    return tuple(u.ravel().tolist()) if isinstance(u, np.ndarray) else u


def _first_of_two(edgecolors, alpha, n, clear):
    """edges of a tuple of two, the first a color and the second no number, under an alpha (n not 2, which matplotlib's
    _combine_masks makes an array): each checked as a color (None as the second an alpha), as matplotlib's collection
    takes them before its alpha, then the first alone, as its to_rgba reads a 2-tuple with an alpha; 'none'
    transparent black, which the alpha leaves so. The edges, and which of them stay clear under the alpha"""
    import numbers
    if alpha is None or n == 2 or not (isinstance(edgecolors, tuple) and len(edgecolors) == 2) or isinstance(
            edgecolors[1], numbers.Real) or not _pair_color_like(edgecolors[0]):
        return edgecolors, clear
    for v in edgecolors if edgecolors[1] is not None else edgecolors[:1]:
        v = _one_color(v)
        _to_rgba(v if isinstance(v, str) else tuple(v))
    first = _one_color(edgecolors[0])
    if isinstance(first, str) and first.lower() == "none":
        return "#00000000", [True]
    return first, None


def _none_pair(v):
    """whether v is a pair _pair_rgba reads as 'none' (transparent black, which an alpha leaves so as an edge)"""
    try:
        return isinstance(v, tuple) and _pair_rgba(v) == "#00000000"
    except Exception:
        return False


def _one_none(c, n):
    """a one-item sequence of exactly 'none' as the edge color of n points, n not 1: no edge, which an alpha leaves
    transparent (matplotlib 3.11.1 keeps its row (0, 0, 0, 0)); one per point (['none'] * n, ['none'] for one point),
    'None' and '#00000000' take the alpha"""
    return isinstance(c, (list, tuple)) and len(c) == 1 and c[0] == "none" and n != 1


def _color_sequence(color):
    """whether color= is a sequence of colors (a list, a 2-D array, a tuple of names or rows), not one color"""
    import numpy as np
    if isinstance(color, str) or _color_alpha_pair(color):
        return False
    if isinstance(color, np.ndarray):
        return color.ndim == 2 or (color.ndim == 1 and color.dtype.kind in "US")
    if isinstance(color, list):
        return True
    return isinstance(color, tuple) and bool(color) and all(isinstance(v, (str, list, tuple)) for v in color)


def _alpha_values(alpha):
    """an alpha array, list, array.array or buffer as its float values now"""
    import numpy as np
    try:
        return np.asarray(alpha.tolist() if isinstance(alpha, memoryview) else alpha, dtype=float).ravel()
    except (TypeError, ValueError):
        return np.array([float(v) for v in alpha], dtype=float)


def _face_rows(c):
    """how many face colors matplotlib's to_rgba_array reads in scatter's colors: 'none' none, one color one"""
    if isinstance(c, str):
        return 0 if c.lower() == "none" else 1
    try:
        return len(_rgba_list(c.tolist() if hasattr(c, "tolist") else c))
    except (TypeError, ValueError):
        return 1


def _edge_alpha_count(edgecolors, m):
    """matplotlib's refusal of m alphas for the edge colors given: a list or tuple of colors takes one alpha or one
    per color (NumPy's broadcast error otherwise), an array of rows one row or one per alpha"""
    import numbers
    import numpy as np
    if m <= 1 or edgecolors is None or isinstance(edgecolors, str) or _color_alpha_pair(edgecolors):
        return
    if isinstance(edgecolors, np.ndarray):
        k = len(edgecolors) if edgecolors.ndim == 2 else 1
        if k != 1 and k != m:
            raise ValueError("The number of colors must match the number of alpha values if there are more than one "
                             "of each.")
        return
    if isinstance(edgecolors, (list, tuple)) and all(isinstance(v, numbers.Real) for v in edgecolors):
        return  # (one RGB(A) color, or none at all)
    if isinstance(edgecolors, (list, tuple)) and len(edgecolors) != m:
        raise ValueError("could not broadcast input array from shape (%d,) into shape (%d,)" % (m, len(edgecolors)))


def _drawn_once(read, fallback):
    """the colors a drawing reads: read at the first drawing and kept (matplotlib converts an alpha array or buffer
    then), the colors at creation if it can't be read"""
    seen = []

    def late():
        if not seen:
            try:
                seen.append(read())
            except Exception:
                seen.append(fallback)
        return seen[0]
    return late


def _css_with_alpha(css, a):
    """a drawn color ('#rrggbb', '#rrggbbaa', 'rgba(r, g, b, a)' or a name) with its alpha replaced by a"""
    import re
    m = re.match(r"rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)", css) if isinstance(css, str) else None
    if m:
        r, g, b = (float(v) / 255 for v in m.groups())
    else:
        r, g, b = _to_rgba(_opaque(css) if isinstance(css, str) else css)[:3]
    return _css_own_alpha((r, g, b, a))


def _scatter_edge(edgecolors, alpha, n):
    """scatter's one edge color as drawn (None: the faces'); an alpha given replaces the color's own, as matplotlib's"""
    if edgecolors is None or (isinstance(edgecolors, str) and edgecolors.lower() in ("none", "face")) \
            or _one_none(edgecolors, n):
        return None
    if isinstance(edgecolors, str):
        css = to_color(edgecolors)
    else:
        # (one color however given: an RGB(A) sequence, (color, alpha), a list or array of one color or of the same one
        # repeated; several different ones, an edge per point, aren't drawn yet)
        given = edgecolors.tolist() if hasattr(edgecolors, "tolist") else edgecolors
        rows = _rgba_list(given)
        if not rows:
            return None
        if len(set(rows)) > 1:
            # (an edge color per point, cycled; 'none' among them no edge)
            # ('none' among them transparent black, which an alpha paints, as matplotlib's)
            return [_opaque(_css_own_alpha(r)) if alpha is not None else _css_own_alpha(r) for r in rows]
        css = _css_own_alpha(rows[0])
    return _opaque(css) if alpha is not None else css


def _nonfinite_mask(values, n):
    """the points matplotlib 3.11.1's cbook._combine_masks masks: a nonfinite entry in any of the values that is a
    sequence of n numbers (strings, colors and anything else not numbers never masking)"""
    import math
    import numbers
    mask = [False] * n
    for v in values:
        if v is None or isinstance(v, (str, bytes)):
            continue
        try:
            items = list(v.tolist() if hasattr(v, "tolist") else v)
        except TypeError:
            continue
        if len(items) != n or not all(isinstance(e, numbers.Real) and not isinstance(e, bool) for e in items):
            continue
        mask = [m or not math.isfinite(float(e)) for m, e in zip(mask, items)]
    return mask


def _mixed_pair_list(c):
    """a list of two entries, a number among them and not only numbers (['red', 0.4]): an array of the two to
    matplotlib's _combine_masks for two points, as a (color, alpha) pair is"""
    import numbers
    return isinstance(c, list) and len(c) == 2 and any(isinstance(v, numbers.Number) for v in c) \
        and not all(isinstance(v, numbers.Number) for v in c)


def _two_point_pair_edges(pair, masked):
    """a (color, alpha) pair as the edges of exactly two points, as matplotlib 3.11.1's _combine_masks makes it an
    array and to_rgba_array reads it: two strings when its entries are names and Python or NumPy numbers (the alpha a
    gray level, each checked with NumPy's string in the error), the two objects otherwise, a number among them no
    color (Invalid RGBA argument); a masked point's entry 'none' (no edge), never read"""
    import numbers
    import numpy as np
    strings = all(isinstance(v, (str, int, float, np.generic)) for v in pair)
    out = []
    for v, m in zip(pair, masked):
        if m:
            out.append("none")
        elif strings:
            v = str(v)
            try:
                gray = float(v)
            except ValueError:
                try:
                    _to_rgba(v)
                except (TypeError, ValueError):
                    raise ValueError("Invalid RGBA argument: np.str_(%r)" % v) from None
            else:
                if not 0 <= gray <= 1:
                    raise ValueError("Invalid string grayscale value np.str_(%r). Value must be within 0-1 range" % v)
            out.append(v)
        elif isinstance(v, numbers.Number):
            raise ValueError("Invalid RGBA argument: %r" % (v,))
        else:
            out.append(v)
    return out


def _scatter_one_edge(edgecolors, alpha, n, clear, rows):
    """scatter's one edge color as drawn: a transparent one (clear: kept so under an alpha) a stroke of no opacity, or
    none when the edges given are several rows, as matplotlib draws them"""
    e = "rgba(0, 0, 0, 0)" if clear else _scatter_edge(edgecolors, alpha, n)
    if (clear or alpha is None) and rows > 1 and isinstance(e, str) and e.replace(" ", "").endswith(",0)"):
        return None
    return e


def _string_array(c):
    """whether c is a NumPy string array or an array-like with a string dtype (a real dtype: a tuple with a
    "dtype" attribute that is only a name is no array)"""
    kind = getattr(getattr(c, "dtype", None), "kind", None)
    return not isinstance(c, (str, bytes)) and kind in ("U", "S")


def _rgba_list(c):
    """matplotlib's to_rgba_array: one color (a name, an RGB(A) tuple) or a sequence of them, as RGBA tuples"""
    import numpy as np
    if isinstance(c, str):
        return [_to_rgba(c)]
    if _color_alpha_pair(c):
        if isinstance(c[0], str) and c[0].lower() == "none":
            return []  # (('none', alpha): no color, as matplotlib's to_rgba_array, the alpha never painting it)
        r = _to_rgba(c[0] if isinstance(c[0], str) else tuple(c[0]))
        return [(r[0], r[1], r[2], float(c[1]))]
    if _string_array(c):
        # (an array of strings is colors one by one, "0.5" a gray level, as _scatter_c reads it)
        c = c.tolist() if hasattr(c, "tolist") else list(c)
        if isinstance(c, (str, bytes)):
            c = [c]
    try:
        # (a sequence with a string in it is colors one by one: "0.5" a gray level, not a number)
        arr = None if isinstance(c, (list, tuple)) and any(isinstance(v, str) for v in c) else np.asarray(c, dtype=float)
    except (ValueError, TypeError):
        arr = None
    if arr is not None:
        if arr.ndim == 1 and arr.size in (3, 4):
            rows = [tuple(arr.tolist())]
            if any(not 0 <= v <= 1 for v in rows[0]):
                # (not one color: matplotlib's to_rgba_array then takes each number as a color, and refuses the first)
                raise ValueError("Invalid RGBA argument: %r" % (c[0],))
        elif arr.ndim == 2 and arr.shape[1] in (3, 4):
            rows = [tuple(r) for r in arr.tolist()]
        elif arr.size == 0:
            return []
        else:
            raise ValueError("Invalid RGBA argument: %r" % (c,))
        if any(v < 0 or v > 1 or (k < 3 and v != v) for r in rows for k, v in enumerate(r)):  # (a NaN alpha passes)
            raise ValueError("RGBA values should be within 0-1 range")
        return [_to_rgba(r) for r in rows]
    return [_to_rgba(v if isinstance(v, str) else tuple(v)) for v in c]


def _css_own_alpha(v):
    """a color scatter's c= gives a point, as drawn: with its own alpha when it has one below 1 (an RGBA tuple, a
    "#rrggbbaa" string), as matplotlib's facecolors keep it"""
    css = to_color(_to_rgba(v) if isinstance(v, str) else v)
    a = _to_rgba(v)[3] if isinstance(v, str) else float(v[3]) if isinstance(v, (tuple, list)) and len(v) == 4 else 1.0
    if not 0 <= a < 1 or not css.startswith("#") or len(css) != 7:
        return css
    return "rgba(%d, %d, %d, %s)" % (int(css[1:3], 16), int(css[3:5], 16), int(css[5:7], 16),
                                     ("%.6f" % a).rstrip("0").rstrip(".") or "0")


def _point_css(vals, t, cmap, alpha=None):
    """_mapped_css of a scatter's values vals, t of the norm: a missing one (kept by plotnonfinite) in the "bad" color,
    whatever number the norm gave it (a BoundaryNorm's index, 0 between equal limits)"""
    out = _mapped_css(t, cmap, alpha)
    for i, v in enumerate(vals.tolist()):
        if v != v:
            out[i] = _mapped_css([math.nan], cmap, alpha[i:i + 1] if getattr(alpha, "ndim", 0) else alpha)[0]
    return out


def _mapped_css(t, cmap, alpha=None):
    """the CSS colors of normalized values t through a colormap object, as drawn: 'none' (no fill) for the
    transparent "bad" color (a value the norm masked, or a map of no colors); alpha, if given, replacing each color's
    but the bad one's, as matplotlib's (a transparent entry of the map is black at that alpha)"""
    import numpy as np
    if not len(t):
        return []
    if alpha is not None and np.ndim(alpha):
        # (an alpha per value: each color's alpha replaced, the bad color (a value the norm masked) left transparent)
        rgba = np.array(cmap(np.asarray(t)), dtype=float).reshape(-1, 4)
        rgba[:, 3] = np.clip(np.asarray(alpha, dtype=float).ravel(), 0, 1)
        tt = np.asarray(t).ravel()
        if tt.dtype.kind == "f":
            rgba[np.isnan(tt)] = 0.0
    else:
        rgba = np.asarray(cmap(np.asarray(t), alpha=alpha), dtype=float).reshape(-1, 4)
    out = []
    for r, g, b, a in rgba.tolist():
        if a == 0 and r == 0 and g == 0 and b == 0:
            out.append("none")  # (no fill, the marker's edge still drawn, as matplotlib's)
        elif a < 1:
            out.append("rgba(%d, %d, %d, %s)" % (round(r * 255), round(g * 255), round(b * 255), ("%.6f" % a).rstrip("0").rstrip(".") or "0"))
        else:
            out.append("#%02x%02x%02x" % (round(r * 255), round(g * 255), round(b * 255)))
    return out


def _norm_for(norm, vmin, vmax):
    """matplotlib's _scale_norm: a norm object (a scale's name 'linear' or 'log' made one), or a Normalize of vmin and
    vmax; a norm object with vmin or vmax too is its ValueError"""
    from matplotlib.colors import Normalize as _Normalize, LogNorm as _LogNorm
    if isinstance(norm, str):
        # (a scale's name: its norm, of vmin and vmax if given)
        if norm not in ("linear", "log"):
            raise NotImplementedError("norm=%r: only 'linear' and 'log' are supported by Sagebrush's matplotlib" % norm)
        return _Normalize(vmin, vmax) if norm == "linear" else _LogNorm(vmin, vmax)
    if norm is None:
        return _Normalize(vmin, vmax)
    if not hasattr(norm, "autoscale_None"):
        raise TypeError("'norm' must be an instance of matplotlib.colors.Norm, str or None, not a %s" % type(norm).__name__)
    if vmin is not None or vmax is not None:
        raise ValueError("Passing a Normalize instance simultaneously with vmin/vmax is not supported.  "
                         "Please pass vmin/vmax as arguments to the norm object when creating it")
    return norm


def _minor_kept(minor, major, lo, hi, log):
    """the minor ticks not at a major one: within 1e-5 of the view, on the axis's scale, as matplotlib's
    get_minorticklocs"""
    # (on a log axis a value at or below 0 transforms to -1000, as matplotlib's LogTransform clips it: one at a
    # nonpositive major tick goes, one with none there is kept)
    tr = (lambda v: math.log10(v) if v > 0 else -1000.0) if log else (lambda v: v)
    tol = abs(tr(hi) - tr(lo)) * 1e-5
    return [v for v in minor if not any(abs(tr(v) - tr(m)) <= tol for m in major)]


def _format_ticks(fmt, pos):
    """the labels a tick formatter set by set_ticks/set_ticklabels gives the ticks pos: by value ('dict'), by
    position ('pos'), or none ('null')"""
    if fmt[0] == "dict":
        return [fmt[1].get(v, "") for v in pos]
    if fmt[0] == "pos":
        return [fmt[1][i] if i < len(fmt[1]) else "" for i in builtin_range(len(pos))]
    return [""] * len(pos)


class _GroupWarned:
    """The once-per-autoscale log warnings given, by key ("x", "y overflow"...), kept for each shared axis by the
    first Axes sharing it: one autoscaling of the shared view, one warning, as matplotlib's"""

    def __init__(self, ax):
        self.ax = ax

    def _set(self, k):
        return self.ax._group(k[:1])[0].__dict__.setdefault("_log_warned", set())

    def __contains__(self, k):
        return k in self._set(k)

    def add(self, k):
        self._set(k).add(k)


# (nonzero: reads of the view that matplotlib doesn't make (autoscale's own) leave a sibling's limits set apart as they are)
_SETTLE_OFF = [0]


def _unwarn(ax, axes):
    """the log warnings of those axes (of the Axes sharing them too) to be given again: data or a scale changed, or
    autoscaling asked for"""
    for a in axes:
        w = ax._group(a)[0].__dict__.setdefault("_log_warned", set())
        for k in [k for k in w if k[:1] == a]:
            w.discard(k)


def _rescale_views(ax, a, old):
    """a scale set on ax's a axis: autoscale the shared view again where matplotlib's set_xscale does (a view held
    while autoscaling forgotten, limits set kept), then drop the fixed major ticks, as its new scale's default
    locators and formatters replace them"""
    import math
    group = ax._group(a)
    # (as matplotlib: it autoscales when the default limits of the major locator change, the old one's (a fixed
    # one's, after set_xticks on any Axes sharing the axis, as a linear scale's) against the new scale's: so to log
    # or from a log scale's own locator, not between linear and fixed ticks)
    def kind(scale, fixed):
        return "log" if scale == "log" and not fixed else "other"
    fixed = any(g._opts.get(a + "ticks") is not None for g in group)
    autoscale = kind(old, fixed) != kind(ax._opts.get(a + "scale", "linear"), False)
    for g in group:
        for k in (a + "ticks", "_" + a + "ticks_given", a + "ticklabels"):
            g._opts.pop(k, None)
    if not autoscale:
        return
    # (with nothing finite plotted on the axis, a view widened or set stays, as matplotlib's autoscale_view of no
    # data keeps it; the initial one (0 to 1) autoscales to the scale's default)
    i = 0 if a == "x" else 2
    def finite(q):
        # (a bar chart's valid bars count even beside one with a NaN position or height)
        if getattr(q, "rects", None):
            j = 0 if a == "x" else 1
            # (a bar with any coordinate not finite adds nothing, as matplotlib's data limits skip its path)
            return any(all(math.isfinite(v) for v in r) for r in q.rects)
        b = q.bbox()
        return b is not None and b[i] is not None and math.isfinite(b[i]) and math.isfinite(b[i + 1])
    has_data = any(finite(q) for g in group for q in g._prims)
    if not has_data:
        for g in group:
            v = g._opts.get("_" + a + "view")
            # (a view only autoscaling made, or the initial one not inverted, autoscales; one set or inverted stays)
            initial = v is None or (tuple(sorted(v)) == (0.0, 1.0) and not g._opts.get(a + "invert"))
            if not (initial or g._opts.get("_" + a + "view_auto")) or g._opts.get(a + "min") is not None:
                return
    for g in group:
        if not g._opts.get("_" + a + "fixed"):
            g._opts.pop("_" + a + "view", None)
            g._opts.pop("_" + a + "view_auto", None)
    return True


def _hold_view(group, a, lim, reader=None):
    """lim (in its direction) held as the view of each Axes of group autoscaling the a axis that holds none: what it
    reads until data asks it to autoscale again, as matplotlib's one shared view, not stale (reader: also its own);
    an Axes not autoscaling it whose limits were dropped takes lim as its limits"""
    for g in group:
        if g is not reader and not g._autoscale_on(a) and g._opts.get(a + "min") is None \
                and g._opts.get(a + "max") is None:
            g._opts[a + "min"], g._opts[a + "max"] = lim
            g._opts.pop("_" + a + "view", None)
            g._opts.pop(a + "invert", None)
        elif (g is reader or g._autoscale_on(a)) and not g._opts.get("_" + a + "off") \
                and g._opts.get(a + "min") is None and g._opts.get(a + "max") is None \
                and g._opts.get("_" + a + "view") is None:
            g._opts["_" + a + "view"] = (min(lim), max(lim))
            g._opts[a + "invert"] = bool(lim[1] < lim[0])


def _same_limits(lo, hi, axis):
    """matplotlib's warning for equal limits (it widens them, as _graphics does)"""
    if lo is not None and hi is not None and lo == hi:
        import warnings
        warnings.warn("Attempting to set identical low and high %slims makes transformation singular; automatically expanding."
                      % axis, UserWarning, stacklevel=4)


def _snapshot(p):
    """a copy of the primitive p with its options as they are now: what a legend draws its swatch from"""
    import copy
    q = copy.copy(p)
    q.options = type(p.options)(p.options)
    # (a legend's own handle has its own label only, '' for a 3-D collection's, as matplotlib's: legend(handles=
    # L.legend_handles) shows that, not the artist's)
    q.options.pop("entry_label", None)
    if hasattr(p, "_style_spec") or getattr(p, "_handle_linestyle", None) is not None:
        # (the style its getters read back (get_color...), its own too: the original's later changes aren't the copy's;
        # a LineCollection's handle's linestyle as its handler gives it)
        q._style_spec = dict(getattr(p, "_style_spec", {}))
        if getattr(p, "_handle_linestyle", None) is not None:
            q._style_spec["linestyle"] = p._handle_linestyle
    if p.kind == "quiver":
        # (a quiver's swatch: its color as of now, the first arrow's once drawn, as matplotlib's legend copies it)
        q.options["color"] = p.swatch
    if getattr(p, "_proxy_colors", None) is not None:
        # (a Line2D made directly: the legend's handle is its own artist, a copy of the line's properties as they
        # are now; the swatch is drawn from the handle's own color specs (its set_color recolors it, the line's
        # doesn't), 'C<n>' resolved when drawn, as matplotlib's)
        q._style_spec = dict(p._style_spec)
        q._proxy_colors = tuple(p._proxy_colors)

        def resolve(q=q):
            c, mfc, mec = q._proxy_colors
            c = q._style_spec.get("color", c)
            given = _resolved_color(c)
            return {"color_given": given, "color": _opaque(given) if q.options.get("alpha") is not None else given,
                    "marker_face": None if mfc is None else _resolved_color(mfc),
                    "marker_edge": None if mec is None else _resolved_color(mec)}
        q.options["color_resolver"] = resolve
    return q


def _eb_entry(p):
    """an errorbar container's legend entry: a copy of the primitive its legend draws (the data line, else the first
    bars) with the container's label, as matplotlib's legend takes the ErrorbarContainer apart from its data line"""
    import copy
    q = copy.copy(p)
    q.options = type(p.options)(p.options)
    q.options["label"] = p.options.get("container_label")
    q.options["label_given"] = p.options.get("container_label_given")
    if getattr(p, "_eb_bar_swatch", None) is not None:
        q.options["legend_bars"] = p._eb_bar_swatch
        if getattr(p, "_eb_bar_alpha", None) is not None:
            q.options["legend_bars_alpha"] = p._eb_bar_alpha
        if getattr(p, "_eb_no_data", False):
            q.options["hidden"] = True
    q._eb_entry = True
    return q


def _legend_loc(loc):
    """a legend's loc as matplotlib checks it: a name, a code 0-10 (as its name) or a pair; "best" placed where it
    covers the least data"""
    if isinstance(loc, str):
        if loc not in _LEGEND_LOCS:
            raise ValueError("%r is not a valid value for loc." % loc)
    elif isinstance(loc, (tuple, list)) and len(loc) == 2:
        loc = (float(loc[0]), float(loc[1]))
    elif isinstance(loc, int) and not isinstance(loc, bool) and 0 <= loc < len(_LEGEND_LOCS):
        loc = _LEGEND_LOCS[loc]
    else:
        raise ValueError("loc must be string, coordinate tuple, or an integer 0-10, not %r" % (loc,))
    return loc


def _handle_artist(p):
    """the artist for a primitive a legend shows, as its legend_handles lists it: a Line2D for a line (markers
    alone too, plot's or a Line2D's), a Rectangle with the shape's face, edge, fill and alpha for a patch, as
    matplotlib's legend handles"""
    if getattr(p, "_eb_entry", False):
        if p._eb_has_bars:
            return _EbLegendBars(p, "collections.LineCollection")
        # (no bars: the data line, a Line2D)
        return Line2D(p)
    if p.kind == "line" or (p.kind == "points" and hasattr(p, "_style_spec")):
        return Line2D(p)
    if p.kind == "polygon":
        from matplotlib.patches import Rectangle as _PRect
        o = p.options
        # (the colors as the patch was given them (an RGBA tuple kept exactly), else as drawn, a drawn 'rgba(...)' read
        # back as RGBA)
        face = o.get("face_given") if o.get("face_given") is not None else _css_rgba(o.get("color"))
        edge = o.get("edge_given") if o.get("edge_given") is not None else _css_rgba(o.get("edgecolor"))
        # (made with a face when it has one, so patch.facecolor isn't read for it)
        r = _PRect((0, 0), 1, 1, facecolor=None if face is None else "none", fill=o.get("fill", True),
                   alpha=o.get("alpha"), linewidth=o.get("linewidth", o.get("thickness")),
                   label=o.get("label_given", o.get("label")))
        # (the colors set as the patch had them, not checked again: one past 1 under its alpha stays as given)
        r._face, r._edge = face, edge
        # (the defaults the patch had when drawn, not those in rcParams now: a shape drawn without an edge has none)
        if edge is None:
            r._edge_rc = None
        if o.get("lw_rc") is not None:
            r._lw_rc = o["lw_rc"]
        if o.get("patch_dash") is not None:
            r._ls, r._dash0 = o["patch_dash"]
            r._scale_dash()
        r._prim = p
        return r
    if p.kind == "axline":
        return _AxLine2D(p)
    return _Artist(p, "patches.Rectangle")


def _css_rgba(c):
    """a drawn CSS color 'rgba(r, g, b, a)' as an RGBA tuple; another as it is"""
    if isinstance(c, str) and c.startswith("rgba(") and c.endswith(")"):
        try:
            r, g, b, a = (float(v) for v in c[5:-1].split(","))
        except ValueError:
            return c
        return (r / 255, g / 255, b / 255, a)
    return c


def _given_rgba(c, alpha=None):
    """a color a patch was given, as RGBA when it was set, as matplotlib stores it: a list changed later, or a 'C0'
    under another color cycle, doesn't change it; None stays None (one it can't read, as it is)"""
    from numbers import Real as _Real
    if isinstance(c, tuple) and len(c) == 2 and isinstance(c[1], _Real) and isinstance(c[0], str) \
            and c[0].lower() == "none":
        c = c[0]  # (a ('none', alpha) pair is 'none', transparent under any alpha)
    if c is None or (isinstance(c, str) and c.lower() == "none"):
        # ('none' stays 'none': transparent under any alpha, as matplotlib's to_rgba('none', alpha))
        return c
    if alpha is None and type(c).__name__ == "_Resolved":
        return tuple(c)  # (a color matplotlib's to_rgba already read when it was set, kept as it is)
    from matplotlib.colors import to_rgba as _rgba
    try:
        return _rgba(c, alpha)
    except (ValueError, TypeError, NotImplementedError):
        return c


def _patches_mod():
    import matplotlib.patches
    return matplotlib.patches


def _patch_prim(p, face_default, proxy=False):
    """the filled polygon a matplotlib.patches shape draws, as add_patch draws it: its face (face_default without
    one), no edge unless one is given, patch.force_edgecolor is set or it isn't filled (then rcParams'
    patch.edgecolor, black by default).  proxy: a plain Patch, which has no shape, as a legend handle: a unit
    square no Axes draws"""
    from matplotlib.patches import Rectangle as _PRect
    vs = [(0, 0), (1, 0), (1, 1), (0, 1)] if proxy else p.get_verts()
    if not getattr(p, "_closed", True) and hasattr(p, "_given_xy") and not proxy:
        vs = list(p._xy)  # (an open Polygon's outline stops before the vertex that would close it, as matplotlib's)
    def css(c):
        # (a color under the patch's alpha: the alpha replaces its own (even one past 1), as matplotlib's: an RGBA
        # sequence (or a one-row array of one) its RGB, a (color, alpha) pair its color)
        if p._alpha is not None and not isinstance(c, str):
            from numbers import Real as _Real
            if isinstance(c, tuple) and len(c) == 2 and isinstance(c[1], _Real) and not isinstance(c[0], _Real):
                c = c[0]
                if isinstance(c, str) and c.lower() != "none":
                    # (a name read as matplotlib reads it, 'C0' from the current color cycle)
                    c = _to_rgba(c)[:3]
            else:
                if hasattr(c, "tolist"):
                    c = c.tolist()
                if isinstance(c, list) and len(c) == 1 and isinstance(c[0], list):
                    c = c[0]
                if hasattr(c, "__len__") and len(c) == 4:
                    c = tuple(c[i] for i in range(3))
        return to_color(c)
    face = css(p._face if p._face is not None else face_default)
    rc_edge = getattr(p, "_edge_rc", None if p._fill else "black")
    edge = css(p._edge) if p._edge is not None else (css(rc_edge) if rc_edge is not None else None)
    # (the outline's linestyle: 'none' draws none, a dashed one dashed, as matplotlib's; solid otherwise)
    ls = p._ls
    if isinstance(ls, str) and ls in ("none", "None", " ", ""):
        edge = None
    lab = p._label
    # (a patch's label is '' when not set, so a legend of explicit handles shows it with no text, as matplotlib's)
    opts = {"color": face, "fill": p._fill, "alpha": p._alpha, "label_given": "" if lab is None else lab,
            "linewidth": p._lw, "face_given": _given_rgba(p._face) if p._face is not None else face_default, "edge_given": _given_rgba(p._edge),
            "label": None if lab is None or str(lab).startswith("_") else str(lab),
            # (a rectangle counts as its box for loc='best', another shape as its outline, as matplotlib's)
            "box_patch": isinstance(p, _PRect), "lw_rc": getattr(p, "_lw_rc", None)}
    if not getattr(p, "_closed", True) and not proxy:
        # (an open Polygon's outline not closed back to its start, as matplotlib's: its face filled as closed)
        opts["open"] = True
    opts["log_clip"] = True
    if not proxy and hasattr(p, "_subpaths"):
        opts["subpaths"], opts["data_bbox"] = p._subpaths(), p._box()
    opts.update({k: v for k, v in p._show_options().items() if v is not ({"clip": True, "hidden": False}.get(k))})
    if edge is not None:
        opts["edgecolor"] = edge
        # (a negative width drawn as its size, as matplotlib's renderers draw it; in points, drawn in pixels)
        width = p.get_linewidth()
        opts["linewidth"], opts["thickness"] = width, abs(width) * PT
        if isinstance(ls, str) and ls in ("--", "dashed", ":", "dotted", "-.", "dashdot"):
            opts["linestyle"] = ls
        dash, off = p._dash_svg()
        if dash:
            opts["dash"], opts["patch_dash"] = dash, (ls, p._dash0)
            if off:
                opts["dash_offset"] = off
        if p._alpha is not None:
            opts["edge_alpha"] = p._alpha
    return Polygon([v[0] for v in vs], [v[1] for v in vs], **opts)


def _lim_args(axis, lo, hi, kw):
    """set_xlim/set_ylim's arguments as matplotlib's: (lo, hi) as one pair, the aliases xmin/xmax (ymin/ymax), emit,
    auto (default False), any other keyword a TypeError; a NaN or infinite limit refused.  Returns (lo, hi, auto,
    emit)."""
    names = ("left", "right", "xmin", "xmax") if axis == "x" else ("bottom", "top", "ymin", "ymax")
    pair = None
    if hi is None and lo is not None and not isinstance(lo, (str, bytes)):
        # (any pair: a tuple, an array, a range, a generator, an object of the old sequence protocol (__getitem__
        # alone), whatever iter() takes, as matplotlib's np.iterable; a 0-d array, which it refuses, is one limit)
        try:
            pair = iter(lo)
        except TypeError:
            pass
    if pair is not None:
        # (unpacked as Python does, a third item not read past)
        import itertools
        items = list(itertools.islice(pair, 3))
        if len(items) != 2:
            # (the count in the message for an exact list, tuple or dict, as Python's unpacking gives it; not for a
            # subclass or another sequence)
            got = (", got %d" % len(lo)) if type(lo) in (list, tuple, dict) else ""
            raise ValueError("too many values to unpack (expected 2%s)" % got if len(items) > 2 else
                             "not enough values to unpack (expected 2, got %d)" % len(items))
        lo, hi = items
    kw = dict(kw)
    emit = kw.pop("emit", True)
    auto = kw.pop("auto", False)
    vmin, vmax = kw.pop(names[2], None), kw.pop(names[3], None)
    if kw:
        raise TypeError("_AxesBase.set_%slim() got an unexpected keyword argument '%s'" % (axis, next(iter(kw))))
    if vmin is not None:
        if lo is not None:
            raise TypeError("Cannot pass both '%s' and '%s'" % (names[0], names[2]))
        lo = vmin
    if vmax is not None:
        if hi is not None:
            raise TypeError("Cannot pass both '%s' and '%s'" % (names[1], names[3]))
        hi = vmax
    lo, hi = [_lim_number(axis, v) for v in (lo, hi)]
    return lo, hi, auto, emit


def _lim_number(axis, v):
    """a limit as the number it stands for, made before anything of the axis changes: one that isn't a number is
    refused here, and every Axes sharing the axis keeps its limits"""
    from numbers import Real
    _text_lim(axis, v)
    if v is None:
        return None
    np = _sys.modules.get("numpy")
    if np is not None and isinstance(v, np.ndarray):
        # (an array of one element is its value; a NaN in one is not refused by matplotlib, which widens the view)
        return float(v.reshape(-1)[0] if v.ndim and v.size == 1 else v)
    f = v if isinstance(v, Real) else float(v)  # (a Decimal)
    if not math.isfinite(f):
        raise ValueError("Axis limits cannot be NaN or Inf")
    return f


def _text_lim(axis, v):
    """A str or bytes limit refused: matplotlib converts it through the axis's units, a category's position, never
    parsing it as a number; Sagebrush's axes have no category units, so it is refused rather than read as one."""
    if isinstance(v, (str, bytes)):
        raise NotImplementedError("set_%slim: a limit of %s (matplotlib's unit conversion: categories) is not "
                                  "supported by Sagebrush's matplotlib" % (axis, type(v).__name__))


def _lim_result(log, given, kept, view):
    """set_xlim's result as matplotlib's: the new limits, floats; on a log axis each one given and kept as it was
    given (2, not 2.0), as its LogLocator leaves them, and one it changed (equal limits widened) a numpy float64"""
    if not log:
        return view
    import numpy as np
    return tuple(g if g is not None and k is not None and g == k and g == v else np.float64(v)
                 for g, k, v in zip(given, kept, view))


def _handle_prim(h):
    """The primitive a legend handle (what plot, bar, axhline... returned) draws; a patch not added to an Axes the
    shape it would draw, as matplotlib's legend takes it"""
    if isinstance(h, _StemContainer):
        p = _snapshot(h._prim)
        p.options["entry_label"] = h.get_label()
        return p
    if isinstance(h, ErrorbarContainer):
        h = h[0] if h[0] is not None else (h[2][0] if h[2] else None)
        p = getattr(h, "_prim", None)
        # (the container's own entry, its label and handle, not its data line's)
        return _eb_entry(p) if p is not None and hasattr(p, "_eb_has_bars") else p
    if getattr(h, "_bar", None) is not None:
        return _bars_mod()._bar_swatch(h)
    if hasattr(type(h), "datavalues"):
        # (a BarContainer: its first bar's swatch and its own label, as matplotlib's HandlerPatch draws it)
        p, lab = _bars_mod()._bars_swatch(h), h.get_label()
        p.options.update(label_given="" if lab is None else lab,
                         label=None if lab is None or lab.startswith("_") else lab)
        return p
    p = getattr(h, "_prim", None)
    if p is None and hasattr(h, "get_verts") and hasattr(h, "_face"):
        # (a plain Patch, a legend proxy with no shape of its own: its swatch alone, as matplotlib's legend draws it)
        proxy = type(h).get_verts is _patches_mod().Patch.get_verts
        # (a plain Patch's edge (patch.edgecolor when patch.force_edgecolor) and width (patch.linewidth) the patch's own
        # defaults, read when it was made and again when its edge, fill, alpha or width was set; any patch's face its
        # default from rcParams' patch.facecolor, read as RGBA when it was made and again when its face, alpha or fill
        # was set, as matplotlib's: _patch_prim draws them)
        rc = getattr(h, "_rc_made", None) or (rcParams["patch.facecolor"], rcParams["patch.edgecolor"],
                                              rcParams["patch.force_edgecolor"], rcParams["patch.linewidth"])
        fd = getattr(h, "_face_default", None) or "#1f77b4"
        p = _patch_prim(h, fd, proxy=proxy)
        if proxy and h._face is None and isinstance(rc[0], str) and rc[0].lower() != "none" \
                and not _re.fullmatch(r"C\d+", rc[0]):
            # (a color name as given while the default is still the one read when the patch was made)
            try:
                if _to_rgba(rc[0]) == fd:
                    p.options["color"] = to_color(rc[0])
            except (ValueError, NotImplementedError):
                pass
        if proxy:
            p.options["linewidth"] = float(h._lw) if h._lw is not None else float(getattr(h, "_lw_rc", rc[3]))
    if p is None:
        raise NotImplementedError("legend handles of type %s are not supported by sagebrush's matplotlib" % type(h).__name__)
    return p


class _DataLim(Line):
    """What update_datalim adds to the data limits: drawn as nothing, counting on the axes it was given values for
    (xs or ys empty: none on that axis)."""

    def __init__(self, xs, ys):
        super().__init__([], [], legend_role="none")
        self.options["hidden"] = True
        self._lim = (min(xs) if xs else None, max(xs) if xs else None, min(ys) if ys else None, max(ys) if ys else None)

    def bbox(self):
        return self._lim


def _claim(artist, ax):
    """An artist added to ax: matplotlib's ValueError when it is already in another Axes."""
    if getattr(artist, "axes", None) is not None and artist.axes is not ax:
        raise ValueError("Can not reset the Axes. You are probably trying to reuse an artist in more than one Axes which is not supported")
    artist.axes = ax


_BUFFER_DTYPES = {"b": "int8", "B": "uint8", "h": "int16", "H": "uint16", "i": "int32", "I": "uint32", "l": "int64",
                  "L": "uint64", "q": "int64", "Q": "uint64", "f": "float32", "d": "float64", "?": "bool"}


def _fill_between_rings(x, y1, y2, where, interpolate, step):
    from matplotlib._fill_between import _fill_between_rings
    return _fill_between_rings(x, y1, y2, where, interpolate, step)


def _rc_font(key):
    """a font size rcParam as matplotlib's validator keeps it: a name lowercased ('Large' is 'large')"""
    v = rcParams[key]
    return v.lower() if isinstance(v, str) else v


def _label_font_now():
    """rcParams['axes.labelsize'] in points now (a relative name of rcParams['font.size'] now, as matplotlib's label
    takes it when the Axes is made or cleared); an invalid one as it is, refused when it is used"""
    fs = _rc_font("axes.labelsize")
    try:
        return _text_font_size(fs)
    except ValueError:
        return fs


def _text_font_size(size):
    from matplotlib.text import _font_size
    return _font_size(size)


def _text_size_arg(fontdict, kw):
    """(given, size): the font size a title or label setter was given, as matplotlib's Text takes it: fontdict's
    then fontsize= or size=; None given is rcParams['font.size'], as matplotlib's. (A number passed second, where
    matplotlib takes fontdict, is the size, as before.)"""
    given, size = False, None
    if isinstance(fontdict, dict):
        for k in ("fontsize", "size"):
            if k in fontdict:
                given, size = True, fontdict[k]
    elif fontdict is not None:
        given, size = True, fontdict
    for k in ("fontsize", "size"):
        if k in kw:
            given, size = True, kw[k]
    return given, size


def _text_color_arg(fontdict, kw):
    """the color a title's or label's setter was given (fontdict's, then color= or c=), or None"""
    color = None
    for d in (fontdict if isinstance(fontdict, dict) else {}, kw):
        for k in ("color", "c"):
            color = d.get(k, color)
    return color


def _text_props(t, kw):
    """a title's or label's Text given x=, y= and its alignments, as matplotlib's Text.update"""
    from matplotlib.text import _check, _HA, _VA
    for k in ("x", "y"):
        if kw.get(k) is not None:
            setattr(t, "_" + k, kw[k])
    for keys, attr, ok in ((("horizontalalignment", "ha"), "_ha", _HA), (("verticalalignment", "va"), "_va", _VA)):
        for k in keys:
            if k in kw:
                setattr(t, attr, _check(kw[k], ok, "align"))


class _Artist:
    def __init__(self, prim, kind):
        self._prim, self._kind = prim, kind

    def set_text(self, s):
        self._prim.string = str(s)
        # (a blank text hidden for being blank (a pie's) drawn once it has some, as matplotlib's)
        if self._prim.string and self._prim.options.pop("_hidden_blank", False):
            self._prim.options["hidden"] = False

    def get_text(self):
        return self._prim.string

    def set_position(self, xy):
        self._prim.x, self._prim.y = float(xy[0]), float(xy[1])

    def set_offsets(self, xy):
        pts = [tuple(p) for p in (xy.tolist() if hasattr(xy, "tolist") else xy)]
        self._prim.xs = [float(p[0]) for p in pts]
        self._prim.ys = [float(p[1]) for p in pts]
        self._prim.options.pop("count", None)  # (the points given now, all counted)
        if hasattr(self, "_offsets"):
            # (what get_offsets reads back, as matplotlib's: each point's first two values)
            import numpy as np
            self._offsets = np.array([p[:2] for p in pts], dtype=float).reshape(-1, 2)

    def set_visible(self, b):
        self._prim.options["hidden"] = not b
        self._prim.options.pop("_hidden_blank", None)  # (its visibility set: kept, whatever text it gets)

    def get_zorder(self):
        from _graphics import _Z_DEFAULT
        z = self._prim.options.get("zorder")
        return z if z is not None else _Z_DEFAULT.get(self._prim.kind, 2)

    def set_zorder(self, z):
        # (drawn by it among the Axes' artists, as matplotlib's: _graphics._z_order; None its class's default)
        if z is None:
            from _graphics import _Z_DEFAULT
            z = _Z_DEFAULT.get(self._prim.kind, 2)
        self._prim.options["zorder"] = z

    def __repr__(self):
        return "<matplotlib.%s object at 0x%x>" % (self._kind, id(self) & 0xffffffffffff)


def _pie_wedge_class():
    """the class of Axes.pie's wedges, _PieWedge, a matplotlib.patches.Wedge whose empty label shows in no legend; made
    the first time it is needed (a pie drawn, or the name read, as pickle reads it), so that matplotlib.patches is
    loaded then, as add_patch loads it, not with pyplot"""
    cls = globals().get("_PieWedge")
    if cls is None:
        from matplotlib.patches import Wedge

        class _PieWedge(Wedge):
            """a wedge of Axes.pie"""

            def get_label(self):
                return self._label

            def set_label(self, s):
                # (the legend's entry too, as matplotlib's; an empty label none)
                self._label = None if s is None else str(s)
                if self._prim is not None:
                    s = self._label
                    self._prim.options.update(label=None if s is None or s == "" or s.startswith("_") else s,
                                              label_given="" if s is None else s, wedge=True)
        _PieWedge.__qualname__ = "_PieWedge"
        _PieWedge.__module__ = __name__
        cls = globals()["_PieWedge"] = _PieWedge
    return cls


# (matplotlib.text.Text's other properties, by their names and aliases: known, not drawn by Sagebrush)
_TEXT_PROPS = frozenset(
    "agg_filter animated antialiased backgroundcolor bbox clip_box clip_on clip_path figure font font_properties "
    "fontproperties fontfamily family fontname name fontfeatures fontstretch stretch fontstyle style fontvariant variant "
    "gid in_layout label language linespacing math_fontfamily mouseover multialignment ma parse_math path_effects picker "
    "position rasterized rotation_mode sketch_params snap text transform transform_rotates_text url usetex wrap x y".split())


def _not_drawn(what, name):
    """a warning, once for each place it comes from, that a keyword matplotlib draws is not drawn here"""
    import warnings
    warnings.warn("%s: %s is not drawn by Sagebrush's matplotlib yet" % (what, name), UserWarning, stacklevel=4)


def _hist_props(kw, step):
    """hist's keywords by their own names (an alias given with its name matplotlib's TypeError), those that change
    nothing drawn left out: one matplotlib draws and Sagebrush doesn't warns, an unknown one is its AttributeError"""
    from matplotlib import patches
    out, by = {}, {}
    for k, v in kw.items():
        n = patches._PATCH_ALIASES.get(k, k)
        if n in by:
            raise TypeError("Got both %r and %r, which are aliases of one another" % (by[n], k))
        by[n] = k
        if n in ("facecolor", "edgecolor", "linewidth", "linestyle", "alpha", "zorder", "fill", "visible", "clip_on"):
            out[n] = v
        elif n in patches._PATCH_LATER and n != "gapcolor" or n == "transform":
            if n == "hatch" and isinstance(v, (list, tuple)) and not v:
                raise TypeError("hatch must not be an empty sequence")
            if v is not None:
                _not_drawn("hist", k)
        elif n in ("xy", "closed") if step else n in ("x", "y", "xy", "width", "height", "angle", "bounds"):
            raise NotImplementedError("hist(..., %s=...) is not supported by Sagebrush's matplotlib yet" % k)
        elif n not in patches._PATCH_INERT:
            raise AttributeError("%s.set() got an unexpected keyword argument %r" % ("Polygon" if step else "Rectangle", k))
    patches._check_alpha(out.get("alpha"))
    return out


def _arc_points(eta1, eta2, per=8):
    """the unit arc matplotlib 3.11's Path.arc makes from eta1 to eta2 (radians, as it gets them): its n cubic
    Bezier segments, 2**ceil(sweep / (pi/2)), their control points from the tangents, as it computes them (a huge
    angle's rounding too), each sampled at per points"""
    import numpy as np
    halfpi = np.pi * 0.5
    d = eta2 - eta1
    if not math.isfinite(d):
        return [(math.cos(eta1), math.sin(eta1))] if math.isfinite(eta1) else []
    n = int(2 ** np.ceil(d / halfpi))
    n = max(n, 1)
    deta = d / n
    t = np.tan(0.5 * deta)
    alpha = np.sin(deta) * (np.sqrt(4.0 + 3.0 * t * t) - 1) / 3.0
    steps = np.linspace(eta1, eta2, n + 1, True)
    c, s_ = np.cos(steps), np.sin(steps)
    out = [(float(c[0]), float(s_[0]))]
    for k in builtin_range(n):
        x0, y0, x3, y3 = c[k], s_[k], c[k + 1], s_[k + 1]
        x1, y1 = x0 - alpha * s_[k], y0 + alpha * c[k]
        x2, y2 = x3 + alpha * s_[k + 1], y3 - alpha * c[k + 1]
        for j in builtin_range(1, per + 1):
            u = j / per
            a, b, cc, dd = (1 - u) ** 3, 3 * u * (1 - u) ** 2, 3 * u * u * (1 - u), u ** 3
            out.append((float(a * x0 + b * x1 + cc * x2 + dd * x3), float(a * y0 + b * y1 + cc * y2 + dd * y3)))
    return out


def _rc_margins(opts):
    """an Axes' margins as rcParams' axes.xmargin and axes.ymargin give them when it is made or cleared (as
    matplotlib's Axes.clear reads them), recorded only where they differ from the default 0.05"""
    for a in ("x", "y"):
        m = rcParams.get("axes.%smargin" % a, 0.05)
        if m is not None and float(m) != 0.05:
            opts[a + "margin"] = float(m)


def _image_aspect(aspect):
    """imshow's aspect as matplotlib's set_aspect reads it: 'auto', 'equal' (1.0), or a number (a string of one too),
    finite and positive; else matplotlib's ValueError"""
    if isinstance(aspect, str) and aspect in ("auto", "equal"):
        return "auto" if aspect == "auto" else 1.0
    a = float(aspect)
    if not (math.isfinite(a) and a > 0):
        raise ValueError("aspect must be finite and positive ")
    return a


def _text_rotation(r):
    """a text's rotation in degrees, as matplotlib's Text.set_rotation reads it: a number (mod 360; an infinite one
    NaN), None or 'horizontal' 0, 'vertical' 90; anything else (a numeric string, a NumPy bool) its ValueError"""
    import numbers
    import numpy as np
    if isinstance(r, numbers.Real) and not isinstance(r, np.bool_):
        return float(r) % 360
    if r is None or (isinstance(r, str) and r == "horizontal"):
        return 0.0
    if isinstance(r, str) and r == "vertical":
        return 90.0
    raise ValueError("rotation must be 'vertical', 'horizontal' or a number, not %s" % (r,))


_ALIGNS = ("center", "right", "left")


def _known_align(v):
    try:
        return bool(v in _ALIGNS)
    except Exception:
        return False


def _text_multialignment(kw):
    """(multialignment, error drawing it) as matplotlib's Text takes it: ma= is checked when it is given
    (set_multialignment: one of 'center', 'right', 'left', compared with ==, None refused, its ValueError); the
    multialignment= argument is kept unchecked, and one not among them fails when the text is drawn, with matplotlib's
    UnboundLocalError (its layout has no offset for it). ma wins when both are given."""
    if "ma" in kw:
        v = kw["ma"]
        if not _known_align(v):
            raise ValueError("%r is not a valid value for align. Supported values are 'center', 'right', 'left'" % (v,))
        return str(v), None
    v = kw.get("multialignment")
    if v is None:
        return None, None
    if _known_align(v):
        return str(v), None
    return None, (UnboundLocalError, "cannot access local variable 'offset_layout' where it is not associated with a value")


def _text_draw_errors(prim, rotation, ma_error):
    """what matplotlib raises drawing the text: an unknown multialignment (any format), a NaN rotation (a PNG)"""
    if ma_error is not None and prim.options.get("later") is None:
        prim.options["later"] = ma_error
    if rotation != rotation:
        prim.options["raster_error"] = (ValueError, "cannot convert float NaN to integer")
    return prim


def _text_look(kw):
    """the options that change how a text is drawn, of text()'s and annotate()'s keywords: visible=, alpha=, the font's
    style and family, parse_math="""
    o = {}
    if not kw.get("visible", True):
        o["hidden"] = True
    if kw.get("alpha") is not None:
        _patches_mod()._check_alpha(kw["alpha"])
        o["alpha"] = float(kw["alpha"])
    if not kw.get("parse_math", rcParams.get("text.parse_math", True)):
        o["parse_math"] = False
    font = []
    for css, keys in (("font-style", ("fontstyle", "style")),
                      ("font-family", ("fontfamily", "fontname", "name", "family"))):
        v = next((kw[k] for k in keys if kw.get(k) is not None), None)
        if v is not None and v not in ("normal", "regular"):
            font.append((css, ", ".join(v) if isinstance(v, (list, tuple)) else str(v)))
    if font:
        o["font"] = font
    return o


def _text_weight(kw):
    """ax.text's or ax.annotate's font weight, as matplotlib's Text takes it (rcParams['font.weight'] by default)"""
    from matplotlib.text import _font_weight, _weight_arg
    given, weight = _weight_arg(None, kw)
    return weight if given else _font_weight(None)


def _weight_opt(weight):
    # (the drawing's weight option: None regular)
    from matplotlib.text import _is_bold
    return "bold" if _is_bold(weight) else None


class _TextArtist(_Artist):
    """What ax.text returns: its string, place, size, rotation, color, alpha and font weight, read and set."""

    def set_text(self, s):
        _Artist.set_text(self, "" if s is None else s)

    def get_position(self):
        return (self._prim.x, self._prim.y)

    def get_rotation(self):
        return self._prim.options.get("rotation", 0.0)

    def set_rotation(self, s):
        self._prim.options["rotation"] = _text_rotation(s)

    def get_fontsize(self):
        return round(self._prim.options["fontsize"] / PT, 12)

    def set_fontsize(self, size):
        self._prim.options["fontsize"] = _text_font_size(size) * PT

    get_size, set_size = get_fontsize, set_fontsize

    def set_color(self, c):
        self._prim.options["color"] = to_color(c)

    def get_alpha(self):
        return self._prim.options.get("alpha")

    def set_alpha(self, a):
        _patches_mod()._check_alpha(a)
        self._prim.options["alpha"] = None if a is None else float(a)

    def get_visible(self):
        return not self._prim.options.get("hidden")

    def _weighted(self, weight):
        self._weight = weight
        return self

    def get_fontweight(self):
        return self._weight

    def set_fontweight(self, weight):
        from matplotlib.text import _font_weight
        self._weight = _font_weight(weight)
        self._prim.options["weight"] = _weight_opt(self._weight)

    get_weight, set_weight = get_fontweight, set_fontweight


class _Annotation(_TextArtist):
    """What ax.annotate returns: xy, the point annotated, read when drawn (set it to move the annotation)."""

    @property
    def xy(self):
        return self._prim.options["_xy"][0]

    @xy.setter
    def xy(self, v):
        from matplotlib._annotations import set_xy
        set_xy(self._prim, v)

    def set_position(self, xy):
        from matplotlib._annotations import set_text_position
        set_text_position(self._prim, xy)

    def get_position(self):
        # (in textcoords' units, as given)
        o = self._prim.options
        x, y = o.get("offset") or (self._prim.x, self._prim.y)
        return (x / o.get("_tk", 1), y / o.get("_tk", 1))


class _FillBetween(_Artist):
    """fill_between's FillBetweenPolyCollection: its polygons' paths, as matplotlib's"""

    def get_paths(self):
        """Each polygon a closed Path: its vertices, then the first again (CLOSEPOLY), as matplotlib's"""
        from matplotlib.path import Path
        return [Path(list(r) + [r[0]], [Path.MOVETO] + [Path.LINETO] * (len(r) - 1) + [Path.CLOSEPOLY])
                for r in self._rings]


class _EbDefault:
    """errorbar's default for a parameter after fmt: its value, shown as the value, told apart from the value given"""
    def __init__(self, value):
        self.value = value

    def __repr__(self):
        return repr(self.value)


_EB_NONE, _EB_FALSE, _EB_ONE = _EbDefault(None), _EbDefault(False), _EbDefault(1)


def _eb_item(v):
    """a NumPy scalar as Python's number (a float32 exactly, then added in doubles), anything else as it is"""
    import numpy as np
    return v.item() if isinstance(v, np.generic) else v


def _eb_refuse_units(v):
    import datetime
    if isinstance(v, (str, bytes, datetime.date, datetime.timedelta)):
        raise NotImplementedError("errorbar of strings, dates or time spans (matplotlib's unit conversion: "
                                  "categories, dates) is not in Sagebrush yet")


def _eb_values(v):
    """errorbar's x or y as matplotlib takes it: (whether it is an object array (anything but a NumPy array), its
    values); a list's items as given, a NumPy array's as NumPy scalars, a single value as one"""
    import numpy as np
    if isinstance(v, np.ndarray):
        if v.dtype.kind in "USMm":
            _eb_refuse_units("")
        a = np.atleast_1d(v)
        if a.dtype.kind == "O":
            vals = a.tolist()
            for e in vals:
                _eb_refuse_units(e)
            return True, vals
        return False, [a[i] for i in range(len(a))]
    if isinstance(v, (str, bytes)) or not np.iterable(v):
        vals = [v]
    else:
        vals = list(v)
    for e in vals:
        _eb_refuse_units(e)
    return True, vals


def _eb_shape(v):
    """a nested list's shape as NumPy reads it: its depth while every level is a list of equal lengths"""
    import numpy as np
    if isinstance(v, (str, bytes)) or not np.iterable(v):
        return ()
    items = list(v)
    subs = [_eb_shape(e) for e in items]
    if items and all(len(t) > 0 for t in subs) and len(set(subs)) == 1:
        return (len(items),) + subs[0]
    return (len(items),)


def _eb_flat(v):
    """a nested list's values, depth first"""
    import numpy as np
    if isinstance(v, (str, bytes)) or not np.iterable(v):
        return [v]
    return [x for e in v for x in _eb_flat(e)]


def _errorevery_mask(n, errorevery):
    """errorbar's errorevery as a mask of the n points, as matplotlib 3.11.1's Axes._errorevery_to_mask (ported,
    matplotlib License, NOTICE.md): N or (start, N) every Nth from start, a slice, or a fancy index"""
    import numbers
    import numpy as np
    if isinstance(errorevery, numbers.Integral):
        errorevery = (0, errorevery)
    if isinstance(errorevery, tuple):
        if len(errorevery) == 2 and all(isinstance(v, numbers.Integral) for v in errorevery):
            errorevery = slice(errorevery[0], None, errorevery[1])
        else:
            raise ValueError("errorevery=%r is a not a tuple of two integers" % (errorevery,))
    elif isinstance(errorevery, slice):
        pass
    elif not isinstance(errorevery, str) and np.iterable(errorevery):
        given = errorevery
        if not isinstance(errorevery, np.ndarray):
            # (a range, a buffer or any other sequence, as NumPy reads a fancy index; an empty one selects nothing)
            items = errorevery.tolist() if hasattr(errorevery, "tolist") else list(errorevery)
            errorevery = np.asarray(items) if items else np.zeros(0, dtype=int)
        try:
            np.zeros(n)[errorevery]
        except (ValueError, IndexError) as err:
            raise ValueError("errorevery=%r is iterable but not a valid NumPy fancy index to match 'xerr'/'yerr'"
                             % (given,)) from err
    else:
        raise ValueError("errorevery=%r is not a recognized value" % (errorevery,))
    mask = np.zeros(n, bool)
    mask[errorevery] = True
    return [bool(v) for v in mask.tolist()]


def _rgba_kept(c):
    """one color as an exact RGBA tuple (matplotlib.colors.to_rgba), for a legend swatch that reads it back; another
    color spec (a list of colors) as given"""
    from matplotlib.colors import to_rgba as _to_rgba
    if isinstance(c, str) and c.lower() == "none":
        return c  # ('none' no colors, read back as an empty (0, 4) array, as matplotlib's; not to_rgba's (0, 0, 0, 0))
    try:
        return tuple(float(v) for v in _to_rgba(c))
    except (ValueError, TypeError):
        return c


class _EbLegendBars(_Artist):
    """an errorbar's legend handle when it has bars: matplotlib's LineCollection of them, the first artist its
    HandlerErrorbar draws; its color, width and alpha read and set as a LineCollection's (its own, the legend's copy)"""

    def _bars(self):
        # (color, width in points as given (drawn at PT pixels each), x bars, y bars)
        o = self._prim.options
        if o.get("legend_bars") is None:
            # (the errorbar's bar width: elinewidth, else its lw/linewidth, else the rcParams default, as matplotlib's)
            w = getattr(self._prim, "_eb_bar_lw", None)
            o["legend_bars"] = (o.get("color"), rcParams["lines.linewidth"] if w is None else w, False, True)
        return o["legend_bars"]

    def get_colors(self):
        import numpy as np
        return np.array(_rgba_array(self._bars()[0], self._prim.options.get("legend_bars_alpha")), dtype=float).reshape(-1, 4)

    get_color = get_edgecolor = get_colors

    def set_color(self, c):
        _rgba_array(c)
        b = self._bars()
        # (the color as given, an RGBA tuple kept exactly: drawn through its CSS form, read back as matplotlib's)
        self._prim.options["legend_bars"] = (_rgba_kept(c),) + tuple(b[1:])

    set_colors = set_edgecolor = set_edgecolors = set_ec = set_color

    def get_alpha(self):
        return self._prim.options.get("legend_bars_alpha")

    def set_alpha(self, a):
        self._prim.options["legend_bars_alpha"] = _alpha_checked(a)

    def get_linewidth(self):
        import numpy as np
        return np.atleast_1d(self._bars()[1])

    get_linewidths = get_linewidth

    def set_linewidth(self, w):
        from numbers import Real
        b = self._bars()
        # (in points, kept as given (an int an int), None the rcParams default, as matplotlib's Collection.set_linewidth)
        w = rcParams["lines.linewidth"] if w is None else w if isinstance(w, Real) else float(w)
        self._prim.options["legend_bars"] = (b[0], w) + tuple(b[2:])

    set_linewidths = set_lw = set_linewidth


_EbLegendBars.__module__, _EbLegendBars.__name__, _EbLegendBars.__qualname__ = ("matplotlib.collections",
                                                                               "LineCollection", "LineCollection")


class _ErrorbarLines(_Artist):
    """an errorbar's LineCollection of bars: its segments, as matplotlib's"""

    def get_segments(self):
        """each bar's two ends, a 2 x 2 array"""
        import numpy as np
        return [np.array(s, dtype=float).reshape(-1, 2) for s in self._segs]


def _scatter_sizes(s):
    """scatter's s as matplotlib keeps it: an array of the sizes as given (dtype kept, a buffer's items too), 36.0
    by default"""
    import numpy as np
    if s is None:
        return np.array([36.0])
    a = np.atleast_1d(np.asarray(s))
    return a.ravel()


def _scatter_sizes_given(s):
    """scatter's s as read when the points are made (a list changed later, or a buffer released, doesn't change
    what get_sizes says): the sizes as given, an array.array's or memoryview's items in its item type; the same array
    on every call, as matplotlib's, so a write through it is kept"""
    import numpy as np
    if s is None or not (hasattr(s, "tolist") and hasattr(s, "itemsize")) or isinstance(s, np.ndarray):
        try:
            a = _scatter_sizes(s)
            return lambda: a
        except Exception:  # (refused as numpy refuses it, when asked)
            return lambda: _scatter_sizes(s)
    fmt = getattr(s, "typecode", None) or getattr(s, "format", "")
    dt = {"f": np.float32, "d": np.float64, "b": np.int8, "h": np.int16, "i": np.int32, "l": np.int64,
          "q": np.int64, "B": np.uint8, "H": np.uint16, "I": np.uint32, "L": np.uint64, "Q": np.uint64}.get(fmt)
    items = s.tolist()
    try:
        a = np.atleast_1d(np.array(items, dtype=dt)).ravel()
        return lambda: a
    except NotImplementedError:
        # (64-bit integers beyond 2**53, which numpy here doesn't hold yet: its NotImplementedError when read)
        return lambda: np.atleast_1d(np.array(items, dtype=dt)).ravel()


_BUFFER_KINDS = {"f": "f", "d": "f", "e": "f", "b": "i", "h": "i", "i": "i", "l": "i", "q": "i", "n": "i",
                 "B": "u", "H": "u", "I": "u", "L": "u", "Q": "u", "N": "u"}


def _scatter_s_read(s):
    """scatter's s read as numpy's asarray reads it, then flattened (matplotlib's np.ma.ravel): its dtype's name, its
    kind, and its values as Python numbers. Read here, not by numpy, so that any sequence (a deque, a UserList, a
    bytearray, nested buffers) and 64-bit integers beyond 2**53 are read as numpy reads them; a str or bytes is one
    value; anything else not a sequence (a generator, a Decimal) an object"""
    import numpy as np
    if isinstance(s, np.ndarray):
        return str(s.dtype), s.dtype.kind, s.ravel().tolist()
    leaves = []

    def walk(v):
        """v's shape, its leaves (kind, value, numpy's dtype or None) appended; None when ragged"""
        if isinstance(v, np.ndarray):
            leaves.extend((v.dtype.kind, t, v.dtype) for t in v.ravel().tolist())
            return v.shape
        if isinstance(v, bytearray):
            leaves.extend(("u", t, np.dtype("uint8")) for t in v)
            return (len(v),)
        fmt = getattr(v, "typecode", None) or (v.format if isinstance(v, memoryview) else None)
        if fmt in _BUFFER_KINDS and hasattr(v, "tolist"):
            items = v.tolist()
            leaves.extend((_BUFFER_KINDS[fmt], t, None) for t in items)
            return (len(items),)
        if isinstance(v, memoryview):
            v = v.tolist()
        if isinstance(v, np.generic):  # (a numpy scalar: its dtype kept, as numpy's asarray keeps it)
            leaves.append((v.dtype.kind, v.item(), v.dtype))
            return ()
        if isinstance(v, (str, bytes, dict)) or not (hasattr(v, "__len__") and hasattr(v, "__getitem__")):
            kind = ("b" if isinstance(v, bool) else
                    "i" if isinstance(v, int) and -2**63 <= v < 2**63 else
                    "u" if isinstance(v, int) and 0 <= v < 2**64 else
                    "f" if isinstance(v, float) else "c" if isinstance(v, complex) else
                    "U" if isinstance(v, str) else "S" if isinstance(v, bytes) else "O")
            leaves.append((kind, v, None))
            return ()
        shapes = {walk(t) for t in v}
        if len(shapes) > 1 or None in shapes:
            return None
        return (len(v),) + (shapes.pop() if shapes else ())

    if walk(s) is None:
        np.asarray(s)  # (ragged: numpy's own error)
        return "object", "O", []
    kinds = {k for k, _, _ in leaves}
    values = [v for _, v, _ in leaves]
    if "O" in kinds:
        return "object", "O", values
    if kinds == {"U"}:
        return "<U%d" % max(len(v) for v in values), "U", values
    if kinds == {"S"}:
        return "|S%d" % max(len(v) for v in values), "S", values
    if kinds & {"U", "S"}:
        try:
            return str(np.asarray(values).dtype), "U", values
        except Exception:
            return "object", "O", values
    default = {"c": "complex128", "f": "float64", "i": "int64", "u": "uint64", "b": "bool"}
    kind = next((k for k in "cfiub" if k in kinds), "f")
    if any(d is not None for _, _, d in leaves):
        # (numpy's dtypes among them, a uint8 or float32 kept: promoted with the others' as numpy's asarray does)
        try:
            dt = np.result_type(*[d if d is not None else default[k] for k, _, d in leaves])
            return str(dt), dt.kind, values
        except Exception:  # (a dtype numpy here doesn't hold yet)
            pass
    return default[kind], kind, values


def _scatter_rows(spec, alpha):
    """the RGBA rows of a color or sequence of colors, as matplotlib's scatter keeps them: 'none' alone no rows, a
    'none' entry transparent black; alpha (one, or one per point) then replacing every row's alpha"""
    import numpy as np
    from numbers import Real as _Real
    if isinstance(spec, str) and spec.lower() == "none":
        return np.zeros((0, 4))
    return _scatter_with_alpha(np.array(_rgba_list(spec), dtype=float).reshape(-1, 4), alpha)


def _scatter_with_alpha(rows, alpha):
    """RGBA rows with alpha (one, or one per point) replacing every row's alpha"""
    import numpy as np
    from numbers import Real as _Real
    if alpha is None:
        return rows
    a = float(alpha) if isinstance(alpha, _Real) else np.asarray(alpha, dtype=float).ravel()
    if not isinstance(a, float) and len(rows) == 1 and a.size != 1:
        rows = np.repeat(rows, a.size, axis=0)
    rows = rows.copy()
    if isinstance(a, float) or a.size == len(rows):
        rows[:, 3] = a
    elif a.size == 1:
        # (one alpha in a sequence: every row's, as NumPy broadcasts it)
        rows[:, 3] = a[0]
    return rows


# (ported from Matplotlib 3.11.1, matplotlib License: MarkerStyle.filled_markers and MarkerStyle.is_filled)
_FILLED = frozenset(".,o v^<>8spPhHDdX*".replace(" ", ""))


def _no_edge(edgecolors):
    """whether scatter's edgecolors draws no edge of its own: None, 'face' or 'none' (not a sequence of colors)"""
    return edgecolors is None or isinstance(edgecolors, str) and edgecolors in ("face", "none")


def _unfilled(marker):
    """whether matplotlib's MarkerStyle(marker).is_filled() is false: the line-only markers (x, +, 1-4, |, _, the
    integer ones, an asterisk tuple (n, 2, angle)) and no marker"""
    if isinstance(marker, bool):
        return False
    if isinstance(marker, str):
        return not (marker in _FILLED or (len(marker) > 1 and marker.startswith("$") and marker.endswith("$")))
    if isinstance(marker, int):
        return True
    if isinstance(marker, tuple) and len(marker) >= 2:
        return marker[1] == 2
    return False


def _scatter_watch(p, art, drawn=None):
    """scatter's points drawn from the arrays its collection's get_offsets and get_sizes return (matplotlib's own,
    not copies): a write through either, p.get_offsets()[0, 0] = 9, reaches the figure, as matplotlib's. drawn: the
    rows drawn (those not left out of a mapped scatter, which keep their places, undrawn), None for all. Read before the
    points are drawn, into their markers only: the data limits stay those of the points as made, as matplotlib's; a
    marker whose size isn't a finite area of 0 or more not painted"""
    def sizes_now():
        try:
            return art.get_sizes().tolist()
        except Exception:  # (sizes numpy refuses: their error when read, as before)
            return None

    def radius(v):
        v = float(v)
        return math.sqrt(v) * PT / 2 if 0 <= v < math.inf else None

    made, listed = art._offsets, p.options.get("sizes") is not None
    # (the offsets array, its values and the sizes' last drawn: set_offsets' new array redrawn even with the same values)
    seen = [made, made.tolist(), sizes_now()]

    def refresh():
        xy, sz = art._offsets.tolist(), sizes_now()
        if art._offsets is seen[0] and xy == seen[1] and sz == seen[2]:
            return
        seen[:] = [art._offsets, xy, sz]
        # (offsets set anew, set_offsets: every row drawn, as set_offsets draws them)
        shown = set(drawn) if drawn is not None and art._offsets is made else None
        mx = [_finite(row[0]) if shown is None or k in shown else None for k, row in enumerate(xy)]
        my = [_finite(row[1]) if shown is None or k in shown else None for k, row in enumerate(xy)]
        if sz is not None:
            if listed:
                r = [radius(v) for v in sz]
                for j, v in enumerate(r[:len(mx)]):
                    if v is None:
                        mx[j] = my[j] = None
                p.options["sizes"] = [0.0 if v is None else v for v in r]
            elif sz:
                r = radius(sz[0])
                if r is None:
                    mx = my = [None] * len(mx)
                else:
                    p.options["size"] = r
        p.marker_xs, p.marker_ys = mx, my

    p._refresh = refresh


def _seq_not_str(v):
    # (a sequence container other than a string: a list, tuple, UserList, deque, ..., as numpy reads them)
    return isinstance(v, _Sequence) and not isinstance(v, (str, bytes))


def _scatter_pairs_refused(edgecolors, n):
    # (edges (or color=) of one (name, alpha) pair per point, in any sequence container: matplotlib's _combine_masks
    # makes them an n x 2 array of strings, whose rows its to_rgba_array refuses when the collection takes its edges)
    if _seq_not_str(edgecolors) and n and len(edgecolors) == n and all(
            isinstance(v, tuple) and len(v) == 2 and isinstance(v[0], str) for v in edgecolors):
        raise ValueError("RGBA sequence should have length 3 or 4")
    if _seq_not_str(edgecolors) and n and len(edgecolors) == n and any(v is None for v in edgecolors):
        raise ValueError("Invalid RGBA argument: None")  # (a None among them, as its to_rgba_array refuses it)


def _scatter_lw_each(v, n):
    # (widths one per point, as matplotlib's _combine_masks reads them for its mask: a sequence of n numbers, one
    # point's too; None for anything else)
    if v is None or isinstance(v, (str, bytes, int, float)):
        return None
    try:
        ws = [float(w) for w in (v.tolist() if hasattr(v, "tolist") else v)]
    except (TypeError, ValueError):
        return None
    return ws if len(ws) == n else None


def _scatter_named_edges(edgecolors, n):
    # (edge names one per point, as matplotlib's _combine_masks masks them on mapped faces: in a sequence container or
    # a 1-D string array; 3 or 4 points unmasked again, as if one RGB(A) color)
    import numpy as np
    return n not in (3, 4) and (_seq_not_str(edgecolors) and any(isinstance(v, str) or v is None for v in edgecolors)
                                or _string_array(edgecolors) and np.ndim(edgecolors) == 1) and len(edgecolors) == n


def _scatter_edges_out(xy, sz, vals, lw, plotnonfinite):
    # (the points whose named edges matplotlib's _combine_masks masks: a position, a size or a width (one per point)
    # not finite, under plotnonfinite too; a mapped value not finite only without it)
    import numpy as np
    out = np.array([not (math.isfinite(float(x)) and math.isfinite(float(y))) for x, y in xy], dtype=bool)
    for per in (sz, lw):
        if isinstance(per, list) and len(per) == len(out):
            out |= np.array([not math.isfinite(float(v)) for v in per], dtype=bool)
    if not plotnonfinite:
        out |= ~np.isfinite(np.asarray(vals, dtype=float).ravel())
    return out


def _scatter_getters(art, xy, s, values, mapped, spec, alpha, edgecolors, marker, plotnonfinite=False, flat_s=None,
                     edge_clear=None, lw=None, masked_out=None):
    """matplotlib's PathCollection getters on what scatter returns (as matplotlib reports them once drawn): the
    offsets as given (float, n x 2), the sizes as given (36.0 by default), the mapped values (None when colors were
    given), and the face and edge colors as RGBA rows (one for a single color, none for 'none'). Colors given are read
    when the points are made (a list changed later, or a 'C0' under another cycle, doesn't change them); mapped values
    through the norm and colormap as they are when read, a point left out (a value, position or size not finite) the
    transparent "bad" color"""
    import array
    import copy
    import math
    import numpy as np
    from matplotlib import colors as _colors
    from matplotlib.colors import Colormap as _Colormap, LogNorm as _LogNorm
    art._offsets = np.array([tuple(p)[:2] for p in xy], dtype=float).reshape(-1, 2)
    # (an alpha array is matplotlib's own: read when the colors are, so a change before the drawing changes them,
    # its float type kept; a buffer (array.array, memoryview) through a view of its own (one the caller releases
    # still reads it), read when the figure is drawn: given colors at the first drawing only, an alpha out of [0, 1]
    # then the drawing's ValueError, mapped ones at each; float32 kept; any other sequence read now; one value per
    # point, flattened)
    alpha_given = alpha

    def flat(a):
        if isinstance(a, memoryview):
            a = np.asarray(a.tolist(), dtype=np.float32 if a.format == "f" else float)
        elif isinstance(a, array.array):
            # (its values as they are now: np.asarray would share its memory, and show a later edit undrawn)
            a = np.asarray(a.tolist(), dtype=np.float32 if a.typecode == "f" else float)
        if isinstance(a, np.ndarray) and a.dtype.kind == "f":
            return a.ravel()
        try:
            return np.asarray(a, dtype=float).ravel()
        except (TypeError, ValueError):
            return np.array([float(v) for v in a], dtype=float)

    if alpha is not None and not isinstance(alpha, (int, float)):
        alpha = flat(alpha)
    buf = memoryview(alpha_given) if isinstance(alpha_given, (array.array, memoryview)) else None
    # (a buffer's alphas as the drawings read them: for given colors, for mapped ones; those it had when made before)
    seen = {"given": alpha, "mapped": alpha, "drawn": False}

    nd = isinstance(alpha_given, np.ndarray)

    def alpha_now(kind="given"):
        if buf is not None:
            return seen[kind]
        if nd:
            # (an array: given colors read at the first drawing and kept, as matplotlib's; before it, and for mapped
            # colors at every drawing, the array as it is now)
            return seen["given"] if kind == "given" and seen["drawn"] else flat(alpha_given)
        return alpha
    sizes = _scatter_sizes_given(s)
    unfilled = _unfilled(marker)

    def given(c, kind="given"):
        # (read now; a color only the drawing understands, 'currentColor', read when asked, its error then; kind
        # "mapped": an edge on mapped faces, whose alphas are read at every drawing, as the faces')
        try:
            rows = _scatter_rows(c, None)
            return lambda: rows if isinstance(c, str) and c.lower() == "none" else _scatter_with_alpha(rows, alpha_now(kind))
        except (ValueError, TypeError):
            try:
                frozen = copy.deepcopy(c)
            except Exception:
                frozen = c
            return lambda: _scatter_rows(frozen, alpha_now(kind))

    face_now = None if mapped is not None else given(spec)
    edge_now = None if edgecolors is None or unfilled or (isinstance(edgecolors, str) and edgecolors == "face") \
        else (lambda: np.zeros((1, 4))) if _one_none(edgecolors, len(xy)) else given(
            edgecolors, "mapped" if mapped is not None else "given")
    if mapped is not None:
        vals0 = np.asarray(values, dtype=float).ravel()
        # (the sizes flattened, as scatter read them)
        sz = flat_s if isinstance(flat_s, list) and len(flat_s) == len(vals0) else None
        dropped = np.array([not plotnonfinite and not (math.isfinite(float(x)) and math.isfinite(float(y)))
                            for x, y in xy] +
                           [False] * max(0, len(vals0) - len(xy)), dtype=bool)[:len(vals0)]
        if sz is not None and not plotnonfinite:
            dropped |= np.array([not math.isfinite(float(v)) for v in sz], dtype=bool)
        if isinstance(lw, list) and len(lw) == len(vals0) and not plotnonfinite:
            dropped |= np.array([not math.isfinite(v) for v in lw], dtype=bool)
        if masked_out is not None and len(masked_out) == len(vals0) and not plotnonfinite:
            dropped |= np.array(masked_out, dtype=bool)  # (the points a two-point pair's mask leaves out)
    # (edge names one per point on mapped faces: matplotlib's _combine_masks masks those of the points left out, and
    # unmasks them again for 3 or 4 points, as if one RGB(A) color)
    out_edges = None
    if mapped is not None and edge_now is not None and len(vals0) == len(xy) and _scatter_named_edges(
            edgecolors, len(xy)):
        out_edges = _scatter_edges_out(xy, sz, vals0, lw, plotnonfinite)

    def face():
        if mapped is not None:
            nrm, cmap_obj = mapped
            vals = vals0
            t = np.asarray(nrm(vals), dtype=float).reshape(vals.shape) if vals.size else vals
            invalid = ~np.isfinite(vals) | np.isnan(t)
            # (a point left out is masked in matplotlib: a colormap's own call gets the masked value as its data,
            # matplotlib's Colormap call the "bad" color; with no masked arrays here, NaN for matplotlib's call and the
            # value for a colormap's own)
            own = type(cmap_obj).__call__ is not _Colormap.__call__
            bad = invalid if own else invalid | dropped
            # (a finite value LogNorm's own call masks, a non-positive one, reaches a colormap's own call as 1.0 under
            # the mask, as a black-box run of Matplotlib 3.11.1 shows; a NaN any other norm, or a LogNorm subclass's
            # own call, returns stays NaN, unmasked. A call that reaches matplotlib's Colormap call, the mask kept
            # by X, X[:], X.copy() or arithmetic, gets the "bad" color there: called again with NaN, as before, since
            # Sagebrush has no masked arrays)
            masked = (np.isfinite(vals) & (vals <= 0) & np.isnan(t) & (type(nrm).__call__ is _LogNorm.__call__)) \
                if own else None
            if own and masked.any():
                with _colors._watch_forward() as seen:
                    out = cmap_obj(np.where(bad & ~masked, np.nan, np.where(masked, 1.0, t)), alpha=alpha_now("mapped"))
                if not seen.hit:
                    return np.array(out, dtype=float).reshape(-1, 4)
            return np.array(cmap_obj(np.where(bad, np.nan, t), alpha=alpha_now("mapped")), dtype=float).reshape(-1, 4)
        return face_now().copy()

    def edge():
        rows = face() if edge_now is None else edge_now().copy()
        if edge_clear and len(rows):
            # (an edge kept transparent under an alpha: a 'none' pair's, a 'none' in a list not one per point)
            rows[np.array([edge_clear[i % len(edge_clear)] for i in range(len(rows))], dtype=bool), 3] = 0.0
        if out_edges is not None and len(rows) == len(out_edges):
            # (the edges of points left out: rows of transparent black, which an alpha paints)
            rows[out_edges, :3] = 0.0
            if alpha_now("mapped") is None:
                rows[out_edges, 3] = 0.0
        return rows

    def on_draw():
        now = flat(buf)
        if now.size != alpha.size:
            # (matplotlib's array holds the buffer: it can't be resized; the alphas stay one per point)
            return
        # (given colors read at the first drawing; edges given on mapped ones at each, as their faces)
        if (not seen["drawn"] or mapped is not None) and (face_now is not None or edge_now is not None):
            if np.any((now < 0) | (now > 1)):
                raise ValueError("'alpha' must be between 0 and 1, inclusive")
            seen["given"] = now
        seen["mapped"], seen["drawn"] = now, True

    if buf is not None:
        art._prim._on_draw = on_draw
    elif nd:
        def on_draw_array():
            if not seen["drawn"]:
                seen["given"], seen["drawn"] = flat(alpha_given).copy(), True
        art._prim._on_draw = on_draw_array
    art.get_offsets = lambda: art._offsets
    art.get_sizes = sizes
    art.get_array = lambda: None if values is None else np.asarray(values, dtype=float).ravel().copy()
    art.get_facecolors = art.get_facecolor = face
    art.get_edgecolors = art.get_edgecolor = edge


class ErrorbarContainer(tuple):
    """What errorbar returns: (data_line, caplines, barlinecols), data_line None with fmt='none'."""

    def __new__(cls, lines, has_xerr=False, has_yerr=False):
        self = tuple.__new__(cls, lines)
        self.lines, self.has_xerr, self.has_yerr = tuple(lines), has_xerr, has_yerr
        return self

    def get_label(self):
        return self._label

    def __repr__(self):
        return "<ErrorbarContainer object of %d artists>" % len(self)


def _bars_mod():
    # (what bar, barh and hist draw and return: loaded with the first bar)
    from matplotlib import _bars
    return _bars


def _by_zorder(p):
    """a primitive as the panel draws it: bars given different zorders since, a part for each"""
    styles = p.options.get("bar_styles")
    levels = sorted({s["zorder"] for s in styles}) if styles else ()
    import copy
    if len(levels) < 2:
        from _graphics import _z_of
        if levels and levels[0] != _z_of(p):
            # (all of them at one since: drawn there, among the others)
            p = copy.copy(p)
            p.options = dict(p.options, zorder=levels[0])
        return [p]
    parts = []
    for z in levels:
        q = copy.copy(p)
        q.options = dict(p.options, zorder=z, bar_level=z, label=p.options.get("label") if z == levels[0] else None)
        parts.append(q)
    return parts


def _axes_style():
    """The rc settings an Axes takes when it is made, as matplotlib's do
    (so a style in a with-block stays with the plots made in it): its
    color cycle, and the options of its panel for each key set to other
    than its default.  A key at its default is left out: the plot then
    follows the page's light or dark theme, as before."""
    g = rcParams._given
    st = {}

    def css(key, opt):
        v = g(key)
        if v is not None:
            st[opt] = to_color(v)
    css("axes.facecolor", "facecolor")
    css("axes.edgecolor", "edgecolor")
    css("axes.labelcolor", "label_color")
    css("xtick.color", "xtick_color")
    css("ytick.color", "ytick_color")
    tc = g("axes.titlecolor")
    if tc is None or tc == "auto":
        css("text.color", "title_color")  # (auto: the text's color)
    else:
        st["title_color"] = to_color(tc)
    for key, opt in (("axes.linewidth", "frame_width"),):
        if g(key) is not None:
            st[opt] = float(g(key)) * PT  # (points, drawn in pixels)
    if any(g(k) is not None for k in ("grid.color", "grid.linewidth", "grid.alpha", "grid.linestyle")):
        from matplotlib._grid import rc_style
        st.update(rc_style())
    if rcParams["axes.grid"]:
        st["grid"] = True
        if (rcParams["axes.grid.axis"], rcParams["axes.grid.which"]) != ("both", "major"):
            from matplotlib._grid import rc_state
            st["_grid_on"] = rc_state()
    if rcParams["axes.axisbelow"] is False:
        st["grid_above"] = True
    elif rcParams["axes.axisbelow"] == "line":
        st["grid_z"] = 1.5
    st["grid_level"] = {False: 2.5, "line": 1.5}.get(rcParams["axes.axisbelow"], 0.5)
    cyc = g("axes.prop_cycle")
    if cyc is not None:
        st["_cycle"] = [to_color(c) for c in cyc.by_key()["color"]] or list(TAB10)
        # (the colors as given, for what reads them back)
        st["_cycle_specs"] = list(cyc.by_key()["color"])
    # (font sizes as matplotlib's: an Axes' tick and axis labels take
    # theirs when it is made, its title when set_title is called)
    st["_sizes"] = {"tick_size": _rc_size("xtick.labelsize", "medium"), "label_size": _rc_size("axes.labelsize", "medium"),
                    "title_size": _rc_size("axes.titlesize", "large")}
    if rcParams.get("ytick.labelsize", "medium") != rcParams.get("xtick.labelsize", "medium"):
        st["_sizes"]["ytick_size"] = _rc_size("ytick.labelsize", "medium")
    st["_tick_weight"] = _rc_weights()
    return st


def _rc_weights():
    """the tick labels' font weight as an Axes is made or cleared, rcParams['font.weight'], checked as matplotlib checks it
    then, with those of its title and labels"""
    from matplotlib.text import _font_weight
    for k in ("axes.titleweight", "axes.labelweight"):
        _font_weight(rcParams[k], warn=False)
    return _font_weight(rcParams["font.weight"])


def _is_dash_pattern(ls):
    """Whether ls is a matplotlib dash pattern, (offset, (on, off, ...))."""
    return isinstance(ls, tuple) and len(ls) == 2 and isinstance(ls[1], (tuple, list)) and \
        all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in ls[1]) and (ls[0] is None or isinstance(ls[0], (int, float)))


def _dash(ls, width):
    """an SVG dasharray for a matplotlib linestyle, or None for a solid line"""
    if isinstance(ls, tuple):
        return ",".join(_fmt_num(float(v) * width) for v in ls[1]) or None
    return DASHES.get({"solid": "-", "dashed": "--", "dashdot": "-.", "dotted": ":"}.get(ls, ls))


def _fmt_num(v):
    return ("%.2f" % v).rstrip("0").rstrip(".")


def _scalar_lw(v):
    """A scalar edge width as a float (a numeric string too, as matplotlib takes it); None for none given or
    anything that isn't one number."""
    if v is None:
        return None
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def _scatter_lw(v):
    """scatter's edge widths as drawn: one number (_scalar_lw), or a list of them, each point's the one at its own index
    (cycled), as matplotlib's collection draws them"""
    if v is None or isinstance(v, (str, bytes, int, float)):
        return _scalar_lw(v)
    try:
        ws = [float(w) for w in (v.tolist() if hasattr(v, "tolist") else v)]
    except (TypeError, ValueError):
        return _scalar_lw(v)
    return None if not ws else ws[0] if len(ws) == 1 else ws


def _lw_each(v):
    """Edge widths, one per artist, from a sequence (bar's per-bar linewidth), a None entry taking matplotlib's
    default patch width; None for anything else."""
    if v is None or isinstance(v, str) or _scalar_lw(v) is not None:
        return None
    try:
        return [_patch_lw() if w is None else float(w) for w in v]
    except (TypeError, ValueError):
        return None


def _patch_lw():
    # (a None entry of a per-bar linewidth sequence: rcParams["patch.linewidth"] as it is set now)
    try:
        return float(rcParams["patch.linewidth"])
    except (KeyError, TypeError, ValueError, NameError):
        return 1.0
_UNITS = ("width", "height", "dots", "inches", "x", "y", "xy")
_K = object()  # (quiver's color not given: matplotlib's 'k')
# (numpy.ma's MaskError, which matplotlib's set_UVC raises for one C with a masked arrow among several)
_MaskError = type("MaskError", (Exception,), {"__module__": "numpy.ma.core"})


def _rgba_array(c, alpha=None):
    """matplotlib's to_rgba_array: c one color or a sequence of them (an (n, 3) or (n, 4) array too), as a list
    of (r, g, b, a); alpha, a number or one per color, replacing each one's; 'none' no colors"""
    import numpy as np
    from numbers import Real
    from matplotlib.colors import _iterable
    if isinstance(c, tuple) and len(c) == 2 and isinstance(c[1], Real):
        if alpha is None:
            c, alpha = c
        else:
            c = c[0]
    al = [float(a) for a in np.asarray(alpha, dtype=float).ravel().tolist()] if alpha is not None and _iterable(alpha) else None
    if isinstance(c, np.ndarray) and c.dtype.kind in "if" and c.ndim == 2 and c.shape[1] in (3, 4):
        rows = [tuple(float(v) for v in r) for r in c.tolist()]
        if al is not None:
            if len(rows) == 1 and len(al) > 1:
                rows = rows * len(al)
            elif len(rows) != len(al):
                raise ValueError("The number of colors must match the number of alpha values if there are more than one of each.")
        out = [r[:3] + (al[i] if al is not None else float(alpha) if alpha is not None else r[3] if len(r) == 4 else 1.0,)
               for i, r in enumerate(rows)]
        if any(v < 0 or v > 1 for r in out for v in r):
            raise ValueError("RGBA values should be within 0-1 range")
        return out
    if isinstance(c, str) and c.lower() == "none":
        return []
    try:
        if al is not None:
            return [tuple(_to_rgba(c, a)) for a in al]
        return [tuple(_to_rgba(c, alpha))]
    except TypeError:
        pass
    except ValueError as e:
        if e.args == ("'alpha' must be between 0 and 1, inclusive",):
            raise
    if isinstance(c, str):
        raise ValueError("%r is not a valid color value." % (c,))
    if len(c) == 0:
        return []
    seq = isinstance(c, (list, tuple))
    lens = {len(cc) if isinstance(cc, (list, tuple)) else -1 for cc in c} if seq else None
    if lens in ({3}, {4}):  # (matplotlib's quick path: the numbers as they are)
        rgba = [tuple(float(v) for v in cc) + ((1.0,) if len(cc) == 3 else ()) for cc in c]
    else:
        rgba = [tuple(_to_rgba(cc)) for cc in c]
    if alpha is not None:
        A = al if al is not None else [float(alpha)]
        if len(A) not in (1, len(rgba)):
            raise ValueError("could not broadcast input array from shape (%d,) into shape (%d,)" % (len(A), len(rgba)))
        rgba = [r[:3] + (A[i] if len(A) > 1 else A[0],) for i, r in enumerate(rgba)]
        if seq:  # (an explicit alpha does not make 'none' visible)
            rgba = [r[:3] + (0.0,) if isinstance(cc, str) and cc == "none" else r for r, cc in zip(rgba, c)]
    return rgba


def _alpha_checked(alpha):
    """a collection's alpha, checked as matplotlib's set_alpha checks it: a number in [0, 1], or an array of them"""
    import numpy as np
    from numbers import Real
    from matplotlib.colors import _iterable
    if alpha is None:
        return None
    if isinstance(alpha, str):
        raise TypeError("alpha must be numeric or None, not a string")
    if not _iterable(alpha):
        if not isinstance(alpha, Real):
            raise TypeError("alpha must be numeric or None, not %s" % (type(alpha),))
        if not 0 <= alpha <= 1:
            raise ValueError("alpha (%s) is outside 0-1 range" % (alpha,))
        return alpha
    from array import array
    if isinstance(alpha, (memoryview, array, bytearray)):
        # (a buffer's numbers, as numpy reads them: array('d'), bytearray, memoryview)
        alpha = alpha.tolist() if isinstance(alpha, (memoryview, array)) else list(alpha)
    A = np.asarray(alpha)
    if A.dtype == object:
        # (not numbers, an iterator or None among them: Python's own comparison refuses them, as numpy's min does)
        vals = A.ravel().tolist() if A.ndim else [A.item()]
        lo, hi = min(vals), max(vals)
        if not (0 <= lo and hi <= 1):
            raise ValueError("alpha must be between 0 and 1, inclusive, but min is %s, max is %s" % (lo, hi))
        return A
    if not (0 <= A.min() and A.max() <= 1):
        raise ValueError("alpha must be between 0 and 1, inclusive, but min is %s, max is %s" % (A.min(), A.max()))
    return A


def _swatch(f):
    """a legend swatch's CSS color from an arrow's (hex color, opacity), 'none' for None"""
    if f is None:
        return "none"
    css, a = f
    return css if a >= 1 else "rgba(%d, %d, %d, %s)" % (int(css[1:3], 16), int(css[3:5], 16), int(css[5:7], 16), _fmt_num(a))


_raster = [False]  # (True while a figure is drawn for a PNG: set by _drawn)


def _drawn(raster, draw):
    """draw(), its colors rounded for a PNG (raster) or an SVG; a draw inside it keeps its own"""
    old, _raster[0] = _raster[0], raster
    try:
        return draw()
    finally:
        _raster[0] = old


def _rgba_css(r):
    """an (r, g, b, a) as the SVG's (hex color, opacity): rounded as matplotlib's to_hex, or an opaque color in a PNG
    as its Agg (int(v * 255 + .5))"""
    a = float(r[3])
    return "#%02x%02x%02x" % tuple(int(float(v) * 255 + 0.5) if _raster[0] and a >= 1 else round(float(v) * 255)
                                   for v in r[:3]), a


class _ArtistList(_Sequence):
    """An Axes' artists of one kind (Axes.patches, Axes.tables): a read-only view of what the Axes holds now, as
    matplotlib's."""

    def __init__(self, ax, kind):
        self._ax, self._kind = ax, kind

    def _items(self):
        return getattr(self._ax, "_" + self._kind)()

    def __len__(self):
        return len(self._items())

    def __getitem__(self, i):
        return self._items()[i]

    def __repr__(self):
        return "<Axes.ArtistList of %d %s>" % (len(self), self._kind)


_ArtistList.__module__, _ArtistList.__qualname__, _ArtistList.__name__ = "matplotlib.axes._base", "_AxesBase.ArtistList", "ArtistList"


class _Cell(tuple):
    """an Axes' box as pyplot places it: (left, top, width, height) as fractions of the figure, top measured down
    from the figure's top; Axes(fig, rect) made by pyplot itself takes one (a rect given directly is matplotlib's
    [left, bottom, width, height])"""


# (Axes.set_anchor's places, as fractions of the room left)
_ANCHORS = {"C": (0.5, 0.5), "SW": (0, 0), "S": (0.5, 0), "SE": (1.0, 0), "E": (1.0, 0.5), "NE": (1.0, 1.0),
            "N": (0.5, 1.0), "NW": (0, 1.0), "W": (0, 0.5)}


# (above 0: a panel made to look at a view, nothing read or held by it)
_PEEK = [0]


class Axes:
    __sagebrush_missing__ = _hint_known("matplotlib.axes.Axes", "matplotlib's Axes", _names.AXES)

    def __init__(self, fig, rect):
        self.figure = fig
        bounds = None
        if isinstance(rect, _Cell):
            self._rect = tuple(rect)
        else:
            # (made directly, Axes(fig, [left, bottom, width, height]) or Axes(fig, bbox): that box in figure
            # coordinates, as add_axes places it, as matplotlib's)
            bounds = tuple(float(v) for v in (rect.bounds if hasattr(rect, "bounds") else rect))
            if len(bounds) != 4:
                raise ValueError("rect must be [left, bottom, width, height], not %r" % (rect,))
            l, b, w, h = bounds
            self._rect = (l, 1 - b - h, w, h)
        self._prims = []
        self._opts = {}
        if bounds is not None:
            self._bounds = bounds
            self._opts["exact"] = True
        _rc_margins(self._opts)
        self._ci = self._pi = self._lcx = 0
        self._style = _axes_style()
        self._axisbelow = rcParams["axes.axisbelow"]  # (as the Axes is made, whatever rcParams becomes)
        # (the labels' font size, rcParams['axes.labelsize'] when the Axes is made, as matplotlib's Axis label)
        self._label_fs, self._label_fw = _label_font_now(), rcParams["axes.labelweight"]
        # (get_facecolor's default, read as the Axes is made: a 'C<n>' from the cycle then, a list not followed)
        from matplotlib.colors import to_rgba as _to_rgba_
        self.__dict__["_facecolor0"] = _to_rgba_(rcParams["axes.facecolor"])
        # (the Axes this one shares its x or y axis with, itself included,
        # one list for all of them; and the one it joined, as matplotlib's
        # _sharex/_sharey)
        self._shared = {"x": None, "y": None}
        self._share_lead = {"x": None, "y": None}

    def _cycle(self):
        return self._style.get("_cycle", TAB10)

    def __repr__(self):
        return "<Axes: >"

    def _color(self, c=None, patch=False):
        """c, or the next color of the cycle: matplotlib's axes have two,
        one for lines (plot, step, errorbar, hist) and one for patches and
        collections (bar, barh, fill_between, scatter, pie)"""
        if c is not None:
            return to_color(c)
        cyc = self._cycle()
        if not cyc:
            raise IndexError("list index out of range")  # (a cycle of no colors, as matplotlib's)
        if patch:
            self._pi += 1
            return cyc[(self._pi - 1) % len(cyc)]
        self._ci += 1
        return cyc[(self._ci - 1) % len(cyc)]

    def _mark_read(self):
        """a limit read: every Axes sharing either axis has seen its autoscale requests so far, as matplotlib's
        _unstale_viewLim clears the stale flag of all the siblings"""
        for a in ("x", "y"):
            for g in self._group(a):
                g.__dict__["_aread_" + a] = g.__dict__.get("_areq_" + a, 0)

    def _mark_read_axis(self, a, group=True):
        """limits set on the a axis: its autoscale requests answered, as matplotlib's Axis._set_lim clears the stale
        flag (of each Axes sharing it, with emit; of this one only without)"""
        for g in (self._group(a) if group else [self]):
            g.__dict__["_aread_" + a] = g.__dict__.get("_areq_" + a, 0)
            # (and the autoscale data asked of a view another Axes keeps its limits on, answered by them)
            g._opts.pop("_" + a + "stale", None)

    def _pending(self, a):
        """whether an Axes sharing the a axis has asked for an autoscale not yet read (matplotlib's stale view)"""
        return any(g.__dict__.get("_areq_" + a, 0) > g.__dict__.get("_aread_" + a, 0) for g in self._group(a))

    def _request(self, *axes):
        """an autoscale asked of this Axes on these axes (matplotlib's _request_autoscale_view): the shared view
        computed again by its next reader"""
        for a in axes:
            self.__dict__["_areq_" + a] = self.__dict__.get("_areq_" + a, 0) + 1
            for g in self._group(a):
                if g.__dict__.get("_unstuck"):  # (bars removed since the view was made)
                    _bars_mod()._unstick(g, a)

    def _add(self, p, scalex=True, scaley=True, request=True):
        if request and p.kind not in ("text", "arrow"):
            if p.kind in ("points", "segments") or p.__dict__.get("_collection", False):
                self._settle()  # (a collection reads the view before it is added, as matplotlib's add_collection)
            for a, scale in (("x", scalex), ("y", scaley)):
                if scale:
                    self._keep_view(a)
            self._flush_datalim(scalex, scaley)  # (new data asks to autoscale: update_datalim's limits seen then)
            st = self.__dict__.setdefault("_stale_view", set())
            if scalex:
                st.add("x")
            if scaley:
                st.add("y")
        self._prims.append(p)
        # (request False, add_patch's: no autoscaling asked for, as matplotlib's; the limits take the shape at the next
        # request)
        if request and p.kind == "axline":
            # (matplotlib's axvline/axhline request autoscaling of their own axis only, and only for a value outside
            # its bounds: one inside asks nothing, its bounds read just before, as matplotlib's get_xbound)
            if p.options.get("autoscale_request", True):
                self._request("x" if p.vertical else "y")
        elif request and p.kind not in ("text", "arrow"):
            self._request(*[a for a, on in (("x", scalex), ("y", scaley)) if on])
        if p.kind in ("text", "arrow"):
            # (text and annotations aren't data: no autoscaling asked for, as matplotlib's)
            return p
        # (a reference line asks only its own axis to autoscale: that axis's warnings given again)
        _unwarn(self, ("x" if p.vertical else "y") if p.kind == "axline" else "xy")
        # (new data autoscales again (on the axes scalex and scaley ask for): a view set_xticks widened, or
        # set_xlim(auto=True) or an image set, is forgotten, by the Axes sharing it too.  Plotted data without a
        # finite value on an axis asks the same, as matplotlib's autoscale_view: the view goes when other data has a
        # value there, or when it is the initial one; else it stays)
        b = p.bbox()
        data = isinstance(p, (Line, Points, Rects, Polygon)) or type(p).__name__ in ("Patches", "Segments", "Quiver")
        for i, a, scale in ((0, "x", scalex), (2, "y", scaley)):
            if not scale:
                continue
            finite = b is not None and b[i] is not None
            if not finite and not data:
                continue
            group = self._group(a)
            if finite and len(group) > 1 and any(g._opts.get("_" + a + "fixed") for g in group):
                # (an Axes sharing the axis keeps its limits: the view held stays, and the first Axes to read it
                # autoscales it if that one autoscales, else it stays, as matplotlib's lazy autoscale_view of the
                # Axes read first, its flag alone deciding)
                for g in group:
                    g.__dict__["_mfrom_" + a] = self
                    g._opts["_" + a + "stale"] = True
                continue
            for ax in group:
                ax.__dict__["_mfrom_" + a] = self
                if finite:
                    ax._opts.pop("_" + a + "view", None)
                    ax._opts.pop("_" + a + "view_auto", None)
                else:
                    ax._drop_unheld_view(a)
        return p

    def _child(self):
        # (matplotlib's label of an artist given none: '_child<n>', n the artists the Axes holds, a LineCollection
        # one whatever lines draw it (_lcx: the lines more than one))
        return "_child%d" % (len(self._prims) - self._lcx)

    def _drop_unheld_view(self, a):
        # (autoscaling asked for without a finite value: a view held goes when other data has a value on the axis,
        # or when it is the initial one (0 to 1, not inverted) or only autoscaling made it; a view set or inverted
        # stays, as matplotlib's mutated viewLim)
        v = self._opts.get("_" + a + "view")
        if v is None:
            return
        initial = tuple(sorted(v)) == (0.0, 1.0) and not self._opts.get(a + "invert")
        if self._has_data(a) or initial or self._opts.get("_" + a + "view_auto"):
            self._opts.pop("_" + a + "view", None)
            self._opts.pop("_" + a + "view_auto", None)

    def _settle(self, a=None):
        """a read of the view (the limits, ticks, a draw), of both axes when a is None, as matplotlib's
        _unstale_viewLim: when an Axes sharing the a axis has asked for an autoscale not yet read (_pending), the
        request is used up by this read; if this Axes autoscales, its new limits are set with emit=True, so an Axes
        whose limits set_xlim(emit=False) set apart, or whose direction differs, takes them too (its own autoscale
        flag kept); if it doesn't, nothing changes"""
        if _SETTLE_OFF[0]:
            return
        for a in (("x", "y") if a is None else (a,)):
            if not self._pending(a):
                continue
            group = self._group(a)
            # (a view this one holds (set, and no finite data to autoscale to) stays, set again nowhere, as
            # matplotlib's autoscale_view returning early)
            act = len(group) > 1 and self._autoscale_on(a) and self._opts.get(a + "min") is None \
                and self._opts.get(a + "max") is None and (self._opts.get("_" + a + "view") is None
                                                          or bool(self._opts.get("_" + a + "view_auto")))
            # (whether that sets the limits: with no finite data a view set stays, as matplotlib's autoscale_view)
            held = self._opts.get("_" + a + "view")
            sets = len(group) > 1 and self._autoscale_on(a) and (self._has_data(a) or held is None
                                                                 or tuple(sorted(held)) == (0.0, 1.0))
            inv = bool(self._opts.get(a + "invert"))
            apart = [ax for ax in group if ax is not self and (ax._opts.get(a + "min") is not None
                     or ax._opts.get(a + "max") is not None or bool(ax._opts.get(a + "invert")) != inv)] if act else []
            if apart:
                r = self._panel().ranges(500, 400)
                lo, hi = (r[0], r[1]) if a == "x" else (r[2], r[3])
                for ax in apart:
                    for k in (a + "invert", "_" + a + "view", "_" + a + "view_auto"):
                        ax._opts.pop(k, None)
                    if ax._opts.get(a + "min") is None and ax._opts.get(a + "max") is None:
                        # (one that autoscales, only its direction apart: autoscaled with this one, its direction now)
                        if inv:
                            ax._opts[a + "invert"] = True
                    else:
                        # (limits of its own: this one's now, the view set, so it doesn't move with later data)
                        ax._opts[a + "min"], ax._opts[a + "max"] = lo, hi
            # (the request used up, by every Axes sharing the axis, as matplotlib's _unstale_viewLim)
            self._mark_read_axis(a)
            if sets:
                self._panel()  # (this Axes' view first, by its own margins; then the others read theirs)
                for g in group:
                    if g is not self:
                        g._limits_set_read("y" if a == "x" else "x")

    def _has_data(self, a):
        """whether any artist of the Axes sharing the a axis has a finite value on it"""
        i = 0 if a == "x" else 2
        return any(b is not None and b[i] is not None for ax in self._group(a) for b in (q.bbox() for q in ax._prims))

    # ------------------------------------------------------------ sharing
    def _group(self, a):
        """The Axes sharing this one's a axis ("x" or "y"), this one too: one
        view of the limits, scale and direction for all of them."""
        return self._shared[a] or [self]

    def _tick_owner(self, a):
        """The Axes whose box gives the ticks of the a axis their room, for all those sharing it: matplotlib's shared
        locator's axis, the first's, until one is cleared (that one's) or a scale is set (_scale_owner's)."""
        group = self._group(a)
        owner = group[0].__dict__.get("_ticks_of_" + a)
        return owner if owner in group else group[0]

    def _scale_owner(self, a):
        """The Axes that has the locators of the a axis after its scale is set: the last of those sharing it in the
        order matplotlib's Grouper keeps, where an Axes that joins comes before the one it joins if both are new."""
        return max(self._group(a), key=lambda ax: ax.__dict__.get("_joined_" + a, 0))

    def _share(self, a, other):
        """Axes.sharex/sharey: this Axes joins other's a axis and takes its
        limits, scale and direction, as matplotlib's."""
        if not isinstance(other, Axes):
            raise TypeError("share%s: other must be an Axes, not %s" % (a, type(other).__name__))
        lead = self._share_lead[a]
        if lead is not None and lead is not other:
            raise ValueError("%s-axis is already shared" % a)
        if other is self:
            return
        for ax in (self, other):
            if "_joined_" + a not in ax.__dict__:
                _JOINED[0] += 1
                ax.__dict__["_joined_" + a] = _JOINED[0]
        if self in other._group(a):
            # (sharing again with the Axes it shares with: its view taken again, as matplotlib's sharex sets it:
            # set_xlim(other.get_xlim(), emit=False, auto=other.get_autoscalex_on()))
            self._take_view(a, other)
            self._take_fixed(a, other)
            auto = other._autos[a][0] if getattr(other, "_lim", None) is not None else other._autoscale_on(a)
            self._set_lim(a, *self._shared_from_lims(a, other), auto=auto, emit=False)
            return
        # (each Axes already sharing, with nothing pending: the view it shows now, which the join leaves it, as
        # matplotlib's sharex sets the joiner's limits alone; one set with emit=False may differ from other's)
        shown = {}
        # (the joiner's scale before the join: matplotlib's sharex sets the limits before it takes other's scale)
        was_log = self._opts.get(a + "scale") == "log"
        if not (other._pending(a) or self._pending(a)):
            for g in other._group(a) + [g for g in self._group(a) if g not in other._group(a)]:
                # (seen without a read: an autoscale pending on its other axis stays pending; the joiner's own too,
                # for a log axis's limit that can't be taken)
                r = g._panel().ranges(500, 400)
                shown[id(g)] = (r[0], r[1]) if a == "x" else (r[2], r[3])
        group = other._group(a)
        for ax in self._group(a):
            if ax not in group:
                group.append(ax)
        for ax in group:
            ax._shared[a] = group
            # (the minor ticks of the axis joined, as matplotlib's shared axes share the locator and formatter)
            for k in ("_" + a + "minor", "_" + a + "minorfmt"):
                if k in other._opts:
                    ax._opts[k] = other._opts[k]
            # (the margins the group autoscales with: the Axes that last asked it to, as one view is shared)
            ax.__dict__["_mfrom_" + a] = other.__dict__.get("_mfrom_" + a, other)
        self._share_lead[a] = other
        # (other's view taken by this Axes alone, as matplotlib's sharex sets it with emit=False: the others in the
        # group keep theirs)
        self._take_view(a, other)
        other._share_ticks(a)
        # (and whether it autoscales, as matplotlib's sharex: limits set on other stay set here too)
        self._take_fixed(a, other)
        if getattr(other, "_lim", None) is not None:
            # (a 3-D Axes joined: its limits and autoscaling, kept in its own form, set here as matplotlib's sharex)
            self._set_lim(a, *other._lim[a], auto=other._autos[a][0], emit=False)
        # (and other's minor locator and formatter, as matplotlib's sharex shares them: its own set before are gone)
        for k in ("_" + a + "minor", "_" + a + "minorfmt"):
            if k in other._opts:
                self._opts[k] = other._opts[k]
            else:
                self._opts.pop(k, None)
        # (then other's limits read, by other, over the group joined (the joiner's pending autoscale too, with other's
        # margins), and set on this Axes, as matplotlib's sharex does: a view held, new data still autoscaling it)
        # (an Axes of the group joined with an autoscale not yet read (its data never read): the view autoscales again
        # over them all, as matplotlib's get_xlim of a stale shared view; the views earlier joins settled go)
        if other._pending(a) and any(g._has_data(a) for g in other._group(a)):
            # (with no data on the axis in the group, matplotlib's autoscale_view keeps the view: nothing to drop)
            # (the group's held views (autoscaling ones: a join's settled view, an image's or one set with auto=True or
            # None) go, as matplotlib's autoscale_view of the stale group sets them all again; limits set and fixed
            # stay. Not pending (an image or a limit set since the last data), the view is kept)
            for g in other._group(a):
                g._opts.pop("_" + a + "view_settled", None)
                if g._opts.get(a + "min") is None and g._opts.get(a + "max") is None and \
                        not g._opts.get("_" + a + "fixed"):
                    g._opts.pop("_" + a + "view", None)
        pending = other._pending(a)
        # (whether other's read below sets the limits, as matplotlib's autoscale_view calls set_xbound: when it
        # autoscales the axis and the group has finite data on it, or its view is still the initial one (0 to 1);
        # with no data and a view set, handle_single_axis returns and nothing is set)
        lims = (other._opts.get(a + "min"), other._opts.get(a + "max"))
        view = lims if None not in lims else other._opts.get("_" + a + "view")
        sets = pending and other._autoscale_on(a) and (other._has_data(a) or view is None
                                                       or tuple(sorted(view)) == (0.0, 1.0))
        if not pending:
            # (nothing pending: the others of the group with no view or limits of their own keep the view they showed,
            # as matplotlib's sharex sets only the joiner's; held before other's read, which the joiner's data would
            # widen, and with an Axes whose autoscaling alone is off would autoscale over the joined group's data)
            for g in other._group(a):
                if g is not self and id(g) in shown and g._opts.get("_" + a + "view") is None \
                        and g._opts.get(a + "min") is None and g._opts.get(a + "max") is None:
                    v = shown[id(g)]
                    g._opts["_" + a + "view"] = (min(v), max(v))
                    g._opts["_" + a + "view_settled"] = (min(v), max(v))
                    g._opts.pop("_" + a + "view_auto", None)
        settled = other._xlim() if a == "x" else other._ylim()
        if sets:
            # (that read set the limits: its set_xbound sets them on each Axes sharing it, emit=True, and each one's
            # _set_lim reads its own viewLim, using up the autoscale pending on its other axis)
            for g in list(other._group(a)):
                if g is not other and g is not self:
                    g._limits_set_read("y" if a == "x" else "x")
        if other._opts.get(a + "min") is None and other._opts.get(a + "max") is None:
            # (held by this Axes, and by those of the group with no view or limits of their own: one kept by an Axes
            # (set with emit=False) stays its own, as matplotlib's sharex sets only the joiner's)
            for g in other._group(a):
                if g is self or (g._opts.get("_" + a + "view") is None and g._opts.get(a + "min") is None
                                 and g._opts.get(a + "max") is None):
                    # (nothing pending: the joiner takes the view other showed before the join, as matplotlib's sharex
                    # sets other's limits on it; the view read after the join would count the joiner's own held one)
                    base = settled if pending else shown.get(id(other), settled)
                    v = base if g is self else (settled if pending else shown.get(id(g), base))
                    if g is self and not pending:
                        v = self._joined_view(a, v, shown.get(id(self)), was_log)
                    g._opts["_" + a + "view"] = (min(v), max(v))
                    g._opts["_" + a + "view_settled"] = (min(v), max(v))
                    g._opts.pop("_" + a + "view_auto", None)
        # (matplotlib's sharex sets the joiner's limits with set_xlim, which reads the joiner's viewLim: an autoscale
        # pending on its other axis is used up now, by every Axes sharing that axis, not left for a later join, #16313)
        self._limits_set_read("y" if a == "x" else "x")

    def _limits_set_read(self, o):
        """the read of this Axes' viewLim that matplotlib's Axis._set_lim makes when it sets limits on its other axis:
        the autoscale pending on axis o is used up by every Axes sharing it, and made by this one if it autoscales o"""
        if self._opts.get("_" + o + "stale") and self._opts.get("_" + o + "fixed") and self._autoscale_on(o):
            # (that read's autoscale_view goes by this Axes' own flag: a peer's limits set with emit=False don't stop
            # it, and its set_xbound gives the peers the new limits)
            from matplotlib._axes_geometry import _autoscale_now
            for g in self._group(o):
                g._opts.pop("_" + o + "stale", None)
            _autoscale_now(self, o)
            # (a peer that doesn't autoscale the axis holds those limits as its own, as matplotlib's _set_lim sets
            # them on it: later data doesn't move them)
            lim = self._xlim() if o == "x" else self._ylim()
            for g in self._group(o):
                if g is not self and not g._autoscale_on(o):
                    g._opts[o + "min"], g._opts[o + "max"] = lim
                    g._opts.pop("_" + o + "view", None)
                    g._opts.pop(o + "invert", None)
        self._xlim() if o == "x" else self._ylim()

    def _joined_view(self, a, v, own, was_log):
        """the view other showed, as the joiner takes it (matplotlib's sharex: set_xlim(other's limits, emit=False)):
        in other's direction; on a log axis, a nonpositive limit ignored with matplotlib's warning, the joiner's own
        limit kept there"""
        lo, hi = v
        if was_log and own is not None and (lo <= 0 or hi <= 0):
            import warnings
            if lo <= 0:
                warnings.warn("Attempt to set non-positive %slim on a log-scaled axis will be ignored." % a, UserWarning, stacklevel=4)
                lo = own[0]
            if hi <= 0:
                warnings.warn("Attempt to set non-positive %slim on a log-scaled axis will be ignored." % a, UserWarning, stacklevel=4)
                hi = own[1]
        self._opts[a + "invert"] = bool(hi < lo)
        return lo, hi

    def _shared_from_lims(self, a, other):
        """other's limits on its a axis, as matplotlib's get_xlim gives them (a 3-D Axes' in its own form)"""
        if getattr(other, "_lim", None) is not None:
            return tuple(other._lim[a])
        return other._xlim() if a == "x" else other._ylim()

    def _take_view(self, a, other):
        """other's limits, scale and direction on its a axis, taken by this Axes only"""
        for k in (a + "min", a + "max", a + "invert", a + "scale", "_" + a + "view", "_" + a + "view_auto"):
            if k in other._opts:
                self._opts[k] = other._opts[k]
            else:
                self._opts.pop(k, None)

    def _take_fixed(self, a, other):
        if other._opts.get("_" + a + "fixed"):
            self._opts["_" + a + "fixed"] = True
        else:
            self._opts.pop("_" + a + "fixed", None)
        # (other's autoscaling alone off: this one's too, with its limits, as matplotlib's sharex copies the flag)
        if other._opts.get("_" + a + "off"):
            self._opts["_" + a + "off"] = True
            for k in (a + "min", a + "max"):
                self._opts[k] = other._opts.get(k)
            self._opts.pop("_" + a + "view", None)
            self._opts.pop(a + "invert", None)
        else:
            self._opts.pop("_" + a + "off", None)

    def sharex(self, other):
        """Share the x axis with other: one view of its limits and scale."""
        self._share("x", other)

    def sharey(self, other):
        """Share the y axis with other: one view of its limits and scale."""
        self._share("y", other)

    def _sync(self, a):
        """This Axes' limits, scale and direction on its a axis, given to the
        Axes sharing it."""
        # (between an Axes whose autoscaling alone is off and one autoscaling, the view itself: limits for the one,
        # a view held for the other, each keeping whether it autoscales, as matplotlib's one shared view)
        # (a view still to autoscale, not read yet: the limits of an Axes whose autoscaling alone is off stay, as
        # nothing has changed matplotlib's view; an Axes not autoscaling with the others takes the limits as they are)
        off = bool(self._opts.get("_" + a + "off"))
        # (its own autoscaling off, the others' still to come: only the scale is given)
        ahead = off and self._pending(a)
        # (a view held while data asked to autoscale it, not read yet, is still to autoscale too)
        pending = not off and not self._opts.get("_" + a + "fixed") and (
            self._opts.get("_" + a + "stale") or self._opts.get("_" + a + "view") is None
            and self._opts.get(a + "min") is None and self._opts.get(a + "max") is None)
        def convert(ax):
            return bool(ax._opts.get("_" + a + "off")) != off and (ax._opts.get("_" + a + "off")
                                                                    or not ax._opts.get("_" + a + "fixed"))
        lim = None
        for ax in self._group(a):
            if ax is not self and not ahead and convert(ax) and (off or not self._opts.get("_" + a + "fixed")) and not pending:
                lim = self._xlim() if a == "x" else self._ylim()
                break
        for ax in self._group(a):
            if ax is not self:
                # (a view held, with whether only autoscaling made it)
                for k in (a + "min", a + "max", a + "invert", a + "scale", "_" + a + "view", "_" + a + "view_auto"):
                    if ahead and k != a + "scale":
                        continue
                    if pending and k != a + "scale" and ax._opts.get("_" + a + "off"):
                        continue
                    if k in self._opts:
                        ax._opts[k] = self._opts[k]
                    else:
                        ax._opts.pop(k, None)
                if lim is not None and convert(ax):
                    for k in (a + "min", a + "max", a + "invert", "_" + a + "view", "_" + a + "view_auto"):
                        ax._opts.pop(k, None)
                    if ax._opts.get("_" + a + "off"):
                        ax._opts[a + "min"], ax._opts[a + "max"] = lim
                    elif not ax._opts.get("_" + a + "fixed"):
                        ax._opts["_" + a + "view"] = (min(lim), max(lim))
                        ax._opts[a + "invert"] = bool(lim[1] < lim[0])

    def _shared_limits(self, a, o):
        """The limits of a shared a axis not set: matplotlib's autoscaling of
        all its Axes' data at once (with a bar chart's zero kept, as its
        sticky edge), in increasing order."""
        group = self._group(a)
        # (computed once, by the Axes read first, with its margins and sticky-edge setting, and the same for all of
        # them until anything it depends on changes: their data, margins, settings and limits, as matplotlib's lazy
        # autoscale_view sets the shared view once)
        # (what asks it to autoscale again, as matplotlib's requests: data with a range on this axis, any data or
        # autoscale() asked of an Axes (its request count), its margins; not a hidden artist, ticks, a direction, the
        # rc mode, tight on the other axis, or an Axes without data joining)
        def rng(p):
            b = p.bbox()
            seg = None if b is None else ((b[0], b[1]) if a == "x" else (b[2], b[3]))
            return None if seg is None or None in seg else seg
        items = []
        for ax in group:
            prs = tuple((id(p), rng(p)) for p in ax._prims if rng(p) is not None)
            req = ax.__dict__.get("_areq_" + a, 0)
            marg = (ax._opts.get(a + "margin"), ax._opts.get("margins"))
            # (an Axes without data or requests is not in it, whatever margins rcParams gave it when made: an empty
            # Axes joining asks nothing, as matplotlib's sharex)
            if prs or req:
                items.append((id(ax), prs, req, marg))
        key = (a, tuple(items))
        cache = group[0].__dict__.get("_shared_view_" + a)
        if cache is not None and cache[0] == key:
            return cache[1]
        prims = [p for ax in group for p in ax._prims if not p.options.get("hidden")]
        oo = {k: v for k, v in o.items() if k not in (a + "min", a + "max", a + "invert", "aspect_ratio", "fit_aspect")}
        oo["undrawn_prims"] = [p for ax in group for p in ax._prims if p.options.get("hidden")]
        # (the margins and the sticky-edge setting of the Axes reading the view, as matplotlib's lazy autoscale_view
        # runs on the Axes whose limits are read first)
        # (every Axes' sticky values, its bars' bases, as matplotlib's sticky edges over a shared axis, unless the
        # reader's use_sticky_edges is off)
        use = getattr(self, "use_sticky_edges", True)
        oo[a + "sticky"] = [v for ax in group for v in ax._opts.get("_" + a + "sticky", ())] if use else []
        r = Panel(prims, **oo).ranges(500, 400)
        out = (r[0], r[1]) if a == "x" else (r[2], r[3])
        group[0].__dict__["_shared_view_" + a] = (key, out)
        # (the view autoscaled again, in the reading Axes' direction (a decreasing view it held too), is set on all of
        # the group that autoscale, as matplotlib's autoscale_view sets it with emit: one direction for them again (a
        # log leader's cla leaves its peers' views decreasing until then))
        inv = bool(self._opts.get(a + "invert")) != bool(self._opts.get("_" + a + "view_rev"))
        if inv:
            o[a + "invert"] = True
        else:
            o.pop(a + "invert", None)
        for g in group:
            if g._opts.get(a + "min") is None and g._opts.get(a + "max") is None \
                    and g._opts.get("_" + a + "view") is None:
                g._opts.pop("_" + a + "view_rev", None)
                if inv:
                    g._opts[a + "invert"] = True
                else:
                    g._opts.pop(a + "invert", None)
        return out

    # ---------------------------------------------------------------- plots
    def _check_plot_groups(self, groups, none_x, kw):
        # (every x, y pair checked first, as matplotlib's _plot_args: a pair whose first dimensions differ is its
        # ValueError before any line is added or any limit held)
        def refused(k, message):
            # (matplotlib makes the earlier groups' lines, unadded, before this group's error: each one that would
            # take the cycle's color has taken it)
            # (a color= or c= keyword decides, None too, over a format's color, as matplotlib's)
            keyed = "color" in kw or "c" in kw
            explicit = kw.get("color", kw.get("c")) is not None
            for x0, y0, fmt0 in groups[:k]:
                if not explicit and (keyed or _parse_fmt(fmt0)[0] is None):
                    sy0 = _plot_shape(y0)
                    sx0 = _plot_shape(x0) if x0 is not None else sy0[:1]
                    self._ci += _plot_lines(sx0, sy0)
            raise ValueError(message)

        for k, (x, y, fmt) in enumerate(groups):
            try:
                _parse_fmt(fmt)
            except ValueError as e:
                refused(k, str(e))
            if y is None or k in none_x:
                refused(k, "x, y, and format string must not be None")
            # (a ragged x or y, a None among sequences too, NumPy's ValueError as matplotlib's asarray raises it)
            for v in ((x, y) if x is not None else (y,)):
                detected = _ragged(v)
                if detected is not None:
                    refused(k, "setting an array element with a sequence." if hasattr(v, "dtype") else
                            "Input could not be cast to an at-least-1D NumPy array" if x is None else
                            "setting an array element with a sequence. The requested array has an inhomogeneous shape "
                            "after %d dimensions. The detected shape was %r + inhomogeneous part." % (len(detected), detected))
            sy = _plot_shape(y)
            sx = _plot_shape(x) if x is not None else sy[:1]
            if sx[:1] != sy[:1]:
                refused(k, "x and y must have same first dimension, but have shapes %s and %s" % (sx, sy))
            if len(sx) > 2 or len(sy) > 2:
                refused(k, "x and y can be no greater than 2D, but have shapes %s and %s" % (sx, sy))
            ncx, ncy = (sx[1] if len(sx) > 1 else 1), (sy[1] if len(sy) > 1 else 1)
            if ncx > 1 and ncy > 1 and ncx != ncy:
                refused(k, "x has %d columns but y has %d columns" % (ncx, ncy))

    def plot(self, *args, **kw):
        # (an alias given with its name is matplotlib's TypeError, before anything is made)
        if "color" in kw and "c" in kw:
            raise TypeError("Got both 'color' and 'c', which are aliases of one another")
        groups, none_x = _plot_groups(args)
        self._check_plot_groups(groups, none_x, kw)
        if any(isinstance(v, bytes) for x, y, _ in groups for v in (x, y)):
            # (one category to matplotlib, b"34" itself; refused, never read as its byte values)
            raise NotImplementedError("plot: bytes as x or y (matplotlib's categories) is not supported by Sagebrush's "
                                      "matplotlib")
        # (scalex/scaley False: that axis not autoscaled for these lines, a view held kept, as matplotlib's; one
        # with data already autoscales with these too, as matplotlib's pending autoscaling does, done lazily)
        scalex, scaley = kw.pop("scalex", True), kw.pop("scaley", True)
        for a, scale in (("x", scalex), ("y", scaley)):
            if not scale and not self._opts.get("_" + a + "fixed") and self._opts.get(a + "min") is None \
                    and self._opts.get(a + "max") is None and self._opts.get("_" + a + "view") is None \
                    and not self._has_data(a):
                lo, hi = self._xlim() if a == "x" else self._ylim()
                # (held on the Axes sharing the axis too, but not over a view one of them holds of its own, as one
                # set_xlim(emit=False) gives it: matplotlib's views are each Axes')
                for g in self._group(a):
                    if g is self or (g._opts.get("_" + a + "view") is None and g._opts.get(a + "min") is None
                                     and g._opts.get(a + "max") is None):
                        g._opts["_" + a + "view"] = (min(lo, hi), max(lo, hi))
        out = []
        for x, y, fmt in groups:
            sy = _plot_shape(y)
            if not _plot_lines(_plot_shape(x) if x is not None else sy[:1], sy):
                continue  # (no columns, so no line: the values not converted)
            # (a None among the coordinates kept, as matplotlib's object array, read back as given and drawn as a gap)
            ys = _list(y, keep_none=True)
            sx = _plot_shape(x) if x is not None else (len(ys),)
            if len(sx) > 1 or len(sy) > 1:
                # (a 2-D x or y: one line per column, a single column used with each of the other's, as matplotlib's
                # _plot_args; none for an array with no columns)
                xs0 = _list(x, keep_none=True) if x is not None else list(builtin_range(len(ys)))
                xcols = [[r[j] for r in xs0] for j in builtin_range(sx[1])] if len(sx) > 1 else [xs0]
                ycols = [[r[j] for r in ys] for j in builtin_range(sy[1])] if len(sy) > 1 else [ys]
                if xcols and ycols:
                    for j in builtin_range(max(len(xcols), len(ycols))):
                        out.extend(self.plot(xcols[j % len(xcols)], ycols[j % len(ycols)], *([] if fmt is None else [fmt]),
                                             scalex=scalex, scaley=scaley, **kw))
                continue
            xs = _list(x, keep_none=True) if x is not None else list(range(len(ys)))
            for v in xs + ys:
                if isinstance(v, int):
                    # (an int too large for a float refused now, before any line is made, as matplotlib's plot; an
                    # int subclass by its value, as NumPy converts it, not its own __float__)
                    int.__float__(v)
            fc, fm, fl = _parse_fmt(fmt)
            ci = self._ci
            color = given = self._color(kw.get("color", kw.get("c", fc)))
            if kw.get("alpha") is not None:
                from matplotlib.patches import _check_alpha
                _check_alpha(kw["alpha"])
                color = _opaque(color)
            ls = kw.get("linestyle", kw.get("ls", fl or rcParams["lines.linestyle"]))
            marker = kw.get("marker", _fmt_marker(fmt))
            if marker is None:
                # (rcParams' marker the default, as matplotlib's)
                marker = rcParams["lines.marker"]
            lw = kw.get("linewidth", kw.get("lw", rcParams["lines.linewidth"]))
            ms = kw.get("markersize", kw.get("ms", rcParams["lines.markersize"]))
            label = kw.get("label")
            o = {"color": color, "color_given": given, "thickness": lw * PT, "linestyle": ls if ls not in ("None", "none", " ", "") else "-",
                 "alpha": kw.get("alpha"), "label": None if label is None or str(label).startswith("_") else str(label),
                 "label_given": None if label is None else str(label)}
            if marker and marker not in ("None", "none", ""):
                o["marker"] = marker
                o["markersize"] = ms * PT / 2
            # (the markers' face and edge colors and edge width as given, as matplotlib's: a face given draws its
            # edge too, the line's color unless one is given; 'auto' the line's color)
            # (unless given, rcParams' lines.markerfacecolor and markeredgecolor as the line is made, 'auto' the
            # line's color)
            auto = lambda c: c is None or (isinstance(c, str) and c == "auto")
            mfc = kw.get("markerfacecolor", kw.get("mfc"))
            mfc = rcParams["lines.markerfacecolor"] if mfc is None else mfc
            mec = kw.get("markeredgecolor", kw.get("mec"))
            mec = rcParams["lines.markeredgecolor"] if mec is None else mec
            mew = kw.get("markeredgewidth", kw.get("mew"))
            mk = {}
            if not auto(mfc) or not auto(mec) or mew is not None:
                mk = {"marker_face": None if auto(mfc) else _resolved_color(mfc),
                      "marker_edge": None if auto(mec) else _resolved_color(mec), "marker_edge_auto": True,
                      "marker_edge_width": float(rcParams["lines.markeredgewidth"] if mew is None else mew) * PT}
                o.update(mk)
            if ls in ("None", "none", " ", ""):
                p = Points(xs, ys, marker=marker or "None", size=ms * PT / 2, color=color, color_given=given, alpha=kw.get("alpha"),
                           label=o["label"], label_given=o["label_given"], **mk)
                p._z_line = 2
            else:
                p = Line(xs, ys, **o)
            # (the style as given, for Line2D's getters, as matplotlib's: the color as given, else the cycle's own
            # entry; the line style's short name, 'None' for no line; the label '_child<n>' when none is given)
            cspec = kw.get("color", kw.get("c", fc))
            if cspec is None:
                # (the Axes' cycle as its style set it, else rcParams', as matplotlib's prop_cycle gives it)
                specs = self._style.get("_cycle_specs") or list(rcParams["axes.prop_cycle"].by_key()["color"])
                cspec = specs[ci % len(specs)] if specs and self._ci > ci else given
            lname = {"solid": "-", "dashed": "--", "dashdot": "-.", "dotted": ":"}
            p._style_spec = {"color": cspec, "linestyle": "None" if ls in ("None", "none", " ", "") else lname.get(ls, ls),
                             "marker": "None" if marker in (None, "", " ", "none") else marker,
                             "linewidth": lw, "markersize": ms, "child_label": self._child(),
                             "markerfacecolor": None if auto(mfc) else mfc,
                             "markeredgecolor": None if auto(mec) else mec,
                             "markeredgewidth": mew}
            out.append(Line2D(self._add(_zed(p, kw), scalex, scaley)))
        if not out:
            # (no line made, from no arguments or arrays with no columns: matplotlib's plot still asks each axis it
            # scales to autoscale, which from no data is -0.055 to 0.055)
            for a, scale in (("x", scalex), ("y", scaley)):
                if scale:
                    self._opts[a + "autoscale_empty"] = True
        return out

    def quiver(self, *args, color=_K, cmap=None, norm=None, label=None, alpha=None, scale=None, scale_units=None,
               units="width", angles="uv", width=None, headwidth=3, headlength=5, headaxislength=4.5, minshaft=1,
               minlength=1, pivot="tail", **kw):
        """A field of arrows, as matplotlib's quiver: quiver([X, Y,] U, V, [C], **kw). X and Y default to the
        indices of U's columns and rows; X and Y as long as U's columns and rows are its grid (meshgrid), else
        they must be as long as each other. U, V and C each give one value per arrow or one for all; an arrow
        whose U, V or C is not finite is not drawn. Each arrow starts at (X, Y) and points along (U, V); its
        length is |(U, V)| / scale axes widths, scale chosen from the drawn arrows' mean length and their
        number as matplotlib's autoscaling does, unless given. angles="xy", scale_units="xy", scale=1 draws
        (U, V) in data units, from (X, Y) to (X + U, Y + V); angles may also be degrees, one per arrow or one.
        C colors the arrows through norm (a Normalize, the data's range by default) and cmap
        (rcParams['image.cmap'] by default); color= gives one color or one per arrow (cycling), alpha= one
        opacity or one per arrow. The arrows are painted one over another in order.

        EXAMPLES::

            sage: import matplotlib.pyplot as plt
            sage: q = plt.quiver([0, 1], [0, 0], [1, 0], [0, 1], color="g")
            sage: q.N, round(q.scale, 6)
            (2, 18.0)
        """
        from matplotlib._quiver import quiver
        return quiver(self, *args, color=color, cmap=cmap, norm=norm, label=label, alpha=alpha, scale=scale,
                      scale_units=scale_units, units=units, angles=angles, width=width, headwidth=headwidth,
                      headlength=headlength, headaxislength=headaxislength, minshaft=minshaft, minlength=minlength,
                      pivot=pivot, **kw)

    def scatter(self, x, y, s=None, c=None, marker=None, cmap=None, alpha=None, label=None,
                edgecolors=None, color=None, vmin=None, vmax=None, **kw):
        # (Matplotlib's size check, before any value is converted: x and y of different sizes are refused, never
        # truncated to the shorter)
        nx, ny = _scatter_size(x), _scatter_size(y)
        if nx is not None and ny is not None and nx != ny:
            raise ValueError("x and y must be the same size")
        # (x and y flattened, as matplotlib ravels them: a point each value; nested sizes compared once flat, as
        # np.ma.ravel's sizes are)
        xs, ys = _scatter_flat(x), _scatter_flat(y)
        if (nx is None or ny is None) and len(xs) != len(ys):
            raise ValueError("x and y must be the same size")
        _scatter_column_refused(x, xs)
        _scatter_column_refused(y, ys)
        n = len(xs)
        classic = bool(rcParams.get("_internal.classic_mode"))
        if s is None:  # (as matplotlib's: the rc marker size squared, read now; 20 in the classic style)
            s = 20 if classic else float(rcParams["lines.markersize"]) ** 2.0
        from matplotlib.colors import _iterable

        def check_alpha(a):
            # (a single alpha, checked as matplotlib's set_alpha: within [0, 1]; a numpy float reported as a Python
            # float, as matplotlib reports it, but the alpha itself kept as given, so a colormap still gets its type.
            # Checked where matplotlib makes the collection: after c is parsed, the marker's warnings and the cycle's
            # color taken)
            if a is None or _iterable(a):
                return a
            import numpy as np
            _alpha_checked(float(a) if isinstance(a, np.floating) else a)
            return a

        given_s = flat_s = s
        if s is not None:
            import numpy as np
            if hasattr(s, "__array__") and not isinstance(s, np.ndarray):
                # (an object numpy reads through its __array__: read once, as matplotlib's asarray, and kept so)
                s = given_s = np.asarray(s)
            # (as matplotlib checks s: numbers that aren't bool, one or one per point; its type first, then its size)
            name, kind, flat_s = _scatter_s_read(s)
            if kind not in "iuf":
                raise ValueError("s must be float, but has type %s" % name)
            if len(flat_s) not in (1, n):
                raise ValueError("s (size %d) cannot be broadcast to match x and y (size %d)" % (len(flat_s), n))
            # (flattened; a single size is every point's)
            s = flat_s[0] if len(flat_s) == 1 and n != 1 else flat_s
            if not hasattr(given_s, "dtype") and not hasattr(given_s, "itemsize"):
                # (get_sizes the sizes as read, in the dtype read: numpy here doesn't read every sequence (a deque,
                # nested buffers) itself)
                given_s = list(flat_s)
                try:
                    given_s = np.array(given_s, dtype=name)
                except Exception:  # (64-bit integers beyond 2**53: refused when read, as before)
                    pass
        # (the points, sizes and values as given, for the collection's getters: those left out of the drawing too)
        given_xy, given_alpha, value_array, mapped_by = list(zip(xs, ys)), alpha, None, None
        # (facecolors, or its alias facecolor, as matplotlib 3.11.1's _parse_scatter_color_args takes them (ported,
        # matplotlib License): with c, c wins, with matplotlib's warning; without, they are the points' colors (never
        # values to map), a color given then the edges' unless edgecolors are. The short aliases fc and ec, and
        # edgecolor, as matplotlib's normalize_kwargs takes them; names looked up in data=, as its _preprocess_data)
        # (two names of one property refused as matplotlib's normalize_kwargs refuses them: the first clashing pair in
        # the keywords' order, edgecolors= last, as its scatter adds it to the keywords)
        canon_of, seen = {"facecolor": "face", "facecolors": "face", "fc": "face", "edgecolor": "edge", "ec": "edge"}, {}
        for k in [k for k in kw if k in canon_of] + (["edgecolors"] if edgecolors is not None else []):
            canon = canon_of.get(k, "edge")
            if canon in seen:
                raise TypeError("Got both %r and %r, which are aliases of one another" % (seen[canon], k))
            seen[canon] = k
        if "fc" in kw:
            kw["facecolor"] = kw.pop("fc")
        if "ec" in kw:
            kw["edgecolor"] = kw.pop("ec")
        data = kw.pop("data", None)
        if data is not None:
            def from_data(v):
                return data[v] if isinstance(v, str) and v in data else v
            c, color, edgecolors = from_data(c), from_data(color), from_data(edgecolors)
            for k in ("facecolor", "facecolors", "edgecolor"):
                if k in kw:
                    kw[k] = from_data(kw[k])
        from collections import UserList
        if isinstance(color, UserList):
            color = list(color)  # (a UserList of colors read as the list it holds, as matplotlib's to_rgba_array)
        facecolors = kw.pop("facecolor", kw.pop("facecolors", None))
        given_edgecolors = edgecolors if edgecolors is not None else kw.get("edgecolor")
        edgecolors = kw.pop("edgecolor", edgecolors)
        # (a pair in a pair, a Decimal alpha: one color, each refused with its own error; color= and edges for two
        # points as given, which matplotlib reads as a color per point, edges for a marker of lines too, which it
        # ignores. An edge from a 'none' pair, or a 'none' in an edge list not one per point, stays transparent under
        # an alpha, as matplotlib's to_rgba_array leaves it)
        edge_src = edgecolors if edgecolors is not None else color
        clear = [True] if _none_pair(edge_src) and n != 2 else [
            isinstance(v, str) and v == "none" for v in edge_src] if isinstance(
            edge_src, (list, tuple)) and len(edge_src) != n and not _color_alpha_pair(edge_src) else None
        try:
            c = _pair_rgba(c)
        except ValueError as err:
            if "RGBA values should be within 0-1 range" in str(err):
                raise  # (as matplotlib's _parse_scatter_color_args passes it on)
            raise ValueError("'c' argument must be a color, a sequence of colors, or a sequence of numbers, not %r"
                             % (c,)) from err
        if n != 2:
            try:
                # (with c, refused below as both given, first)
                color = _pair_rgba(color) if c is None else color
            except ValueError as err:
                raise ValueError("'color' kwarg must be a color or sequence of color specs.  For a sequence of values "
                                 "to be color-mapped, use the 'c' argument instead.") from err
            if not _unfilled(marker if marker is not None else rcParams["scatter.marker"]):
                edgecolors = _pair_rgba(edgecolors)
        clear = clear if clear and any(clear) else None
        if color is not None and c is not None:
            raise ValueError("Supply a 'c' argument or a 'color' kwarg but not both; they differ but their "
                             "functionalities overlap.")
        c_mappable = True
        if color is not None and c is None and facecolors is None and _color_sequence(color):
            # (several colors, or a list of one, in color=: matplotlib's faces and edges, as its kwcolor; one color
            # keeps the plain path)
            facecolors = color
        if facecolors is not None:
            if c is not None:
                import warnings
                warnings.warn("You passed both c and facecolor/facecolors for the markers. c has precedence over "
                              "facecolor/facecolors. This behavior may change in the future.", UserWarning, stacklevel=2)
            else:
                if color is not None:
                    try:
                        edge_rows = _rgba_list(color)
                    except (TypeError, ValueError) as err:
                        raise ValueError("'color' kwarg must be a color or sequence of color specs.  For a sequence of "
                                         "values to be color-mapped, use the 'c' argument instead.") from err
                    if edgecolors is None:
                        edgecolors = color
                    color = None
                try:
                    # (a pair in a pair, a Decimal alpha: one color, as c; quoted as given)
                    c, c_mappable = _pair_rgba(facecolors), False
                except ValueError as err:
                    if "RGBA values should be within 0-1 range" in str(err):
                        raise
                    raise ValueError("'c' argument must be a color, a sequence of colors, or a sequence of numbers, "
                                     "not %r" % (facecolors,)) from err
                # (checked now, before the marker's warnings, as matplotlib parses the colors first)
                _scatter_c(c, n, False)
        # (the configured edges only when no color is given: matplotlib's color= is the edges' color first; not in the
        # classic style, as matplotlib's; a marker of lines or a hollow one then takes its face color, below)
        if edgecolors is None and color is None and not classic \
                and rcParams.get("scatter.edgecolors", "face") != "face":
            edgecolors = rcParams["scatter.edgecolors"]
        if marker is None:
            marker = rcParams["scatter.marker"]
        hollow = _unfilled(marker) or rcParams.get("markers.fillstyle") == "none"
        if edgecolors is not None and hollow and given_edgecolors is None:
            # (edges only from color= or the rc default: no warning, as matplotlib's warns of the edgecolors given)
            edgecolors = "face"
        elif edgecolors is not None and hollow:
            # (as matplotlib's: a marker of lines, or a hollow one, only takes the face color as its edge; the warning's text
            # ported from Matplotlib 3.11.1's Axes.scatter, matplotlib License)
            import warnings
            warnings.warn("You passed an edgecolor/edgecolors (%r) for an unfilled marker (%r).  Matplotlib is ignoring "
                          "the edgecolor in favor of the facecolor.  This behavior may change in the future."
                          % (edgecolors, marker), UserWarning, stacklevel=2)
            edgecolors = "face"
        if isinstance(edgecolors, str) and edgecolors.lower() in ("face", "none"):
            edgecolors = edgecolors.lower()
        pair = edgecolors if edgecolors is not None else None if hollow or c is not None else color
        pair_masked = None
        if n == 2 and (_color_alpha_pair(pair) or _mixed_pair_list(pair)):
            # (a (color, alpha) pair as the edges of exactly two points, color='s too: an edge per point, as
            # matplotlib's _combine_masks makes it an array; its points masked as there, the mapped values as its
            # float array (None NaN, a column flat, bools numbers), plotnonfinite's not)
            import numpy as np
            try:
                mapped = None if kw.get("plotnonfinite") or isinstance(c, str) else np.asarray(c, dtype=float).ravel()
            except (TypeError, ValueError):
                mapped = None
            masked = _nonfinite_mask([xs, ys, s, kw.get("linewidths", kw.get("linewidth", kw.get("lw"))), mapped], n)
            edgecolors = _two_point_pair_edges(pair, masked)
            # (a masked point not drawn, out of the data limits and the norm: at no position, as a nonfinite one)
            xs = [math.nan if m else v for v, m in zip(xs, masked)]
            ys = [math.nan if m else v for v, m in zip(ys, masked)]
            pair_masked = masked
        if marker == ",":  # (as matplotlib's scatter: a square, with its warning)
            import warnings
            warnings.warn("The pixel maker ',' is not supported on scatter(); using a finite-sized square instead, which is "
                          "not necessarily 1 pixel in size. Use the square marker 's' instead to suppress this warning.",
                          UserWarning, stacklevel=2)
            marker = "s"
        if c is None or color is not None:
            edgecolors, clear = _first_of_two(edgecolors, alpha, n, clear)
        colors = clim = kept_idx = mapped_alpha = mapped_t = mapped_cm = drawn = None
        count = {}  # (the points a mapped scatter leaves out not counted in its description, as when they were removed)
        if c is not None and color is None:
            # (matplotlib's _parse_scatter_color_args and _combine_masks: numbers as many as the points are mapped
            # through the norm and colormap, anything else is colors; a point whose x, y, size or mapped value isn't
            # finite is left out, of the drawing, the data limits and the norm's autoscaling)
            import numpy as np
            mapped, carr = _scatter_c(c, n, c_mappable)
            edgecolors, clear = _first_of_two(edgecolors, alpha, n, clear)  # (after c is read, as matplotlib's)
            if mapped:
                # (with plotnonfinite, a point at a non-finite position kept, not drawn until its offset is written, and
                # one of a value not finite, drawn in the colormap's "bad" color)
                pnf = bool(kw.get("plotnonfinite"))
                keep = [pnf or math.isfinite(float(a)) and math.isfinite(float(b)) and math.isfinite(v)
                        for a, b, v in zip(xs, ys, carr.tolist())]
                if s is not None and not isinstance(s, (int, float)) and len(_list(s)) == n:
                    keep = [k and math.isfinite(float(v)) for k, v in zip(keep, _list(s))]
                # (a width not finite leaves its point out too, as matplotlib's _combine_masks masks it with the sizes)
                lw_m = _scatter_lw_each(kw.get("linewidths", kw.get("linewidth", kw.get("lw"))), n)
                if lw_m is not None:
                    keep = [k and math.isfinite(v) for k, v in zip(keep, lw_m)]
                if not _unfilled(marker if marker is not None else rcParams["scatter.marker"]) and \
                        _scatter_named_edges(edgecolors, n):
                    # (edge names of the points matplotlib's _combine_masks masks never read, as its to_rgba_array
                    # never sees them: transparent, which the getters report as its masked rows)
                    sz_m = _list(s) if s is not None and not isinstance(s, (int, float)) else None
                    out_m = _scatter_edges_out(list(zip(xs, ys)), sz_m, carr, lw_m, pnf)
                    if out_m.any():
                        # (a number among them a gray level, as the string array matplotlib makes of them reads it)
                        edgecolors = ["none" if o else str(v) if isinstance(v, (int, float)) and not isinstance(v, bool)
                                      else v for v, o in zip(edgecolors, out_m.tolist())]
                # (a point left out stays in its place, at no position, so that every per-point sequence (sizes, colors,
                # alphas, edge colors, widths) is read at the point's own index, as matplotlib masks it: the kept ones'
                # indices, for the values the norm and colormap see, and the rows a write through the offsets redraws)
                kept = drawn = kept_idx = [i for i, k in enumerate(keep) if k]
                count = {"count": len(kept)}
                xs = [v if k else math.nan for v, k in zip(xs, keep)]
                ys = [v if k else math.nan for v, k in zip(ys, keep)]
                vals = np.array([v if math.isfinite(v) else math.nan for v, k in zip(carr.tolist(), keep) if k], dtype=float)
                _scatter_pairs_refused(edgecolors, n)  # (as matplotlib's collection takes its edges, before its alpha)
                alpha = check_alpha(alpha)  # (before the norm, as matplotlib's collection is made before it is scaled)
                # (an alpha per point: each color's own, kept in the colors, as matplotlib's alpha array; checked before the
                # norm or anything else changes)
                per_point = alpha is not None and not isinstance(alpha, (int, float))
                if per_point:
                    try:
                        alpha = np.asarray(alpha.tolist() if isinstance(alpha, memoryview) else alpha,
                                           dtype=float).ravel()
                    except (TypeError, ValueError):
                        alpha = np.array([float(v) for v in alpha], dtype=float)
                    # (as matplotlib checks it: within [0, 1], one per point)
                    # (a NaN among them makes numpy's min and max NaN: refused too)
                    lo_a, hi_a = (math.nan, math.nan) if np.isnan(alpha).any() else (alpha.min(), alpha.max())
                    if alpha.size and not (lo_a >= 0 and hi_a <= 1):
                        raise ValueError("alpha must be between 0 and 1, inclusive, but min is %s, max is %s"
                                         % (lo_a, hi_a))
                    try:
                        _edge_alpha_count(edgecolors, alpha.size)  # (the edges' count, as the collection's set_alpha)
                    except ValueError:
                        _rgba_list(edgecolors)  # (an edge that is no color refused first, as its collection takes it)
                        raise
                    if alpha.size != len(keep):
                        raise ValueError("Data array shape, (%d,) is incompatible with alpha array shape, (%d,). This can "
                                         "occur with the deprecated behavior of the \"flat\" shading option, in which a "
                                         "row and/or column of the data array is dropped." % (len(keep), alpha.size))
                cmap = _cmap(cmap)
                nrm = _norm_for(kw.pop("norm", None), vmin, vmax)
                finite_c = carr.astype(float).ravel()
                finite_c = finite_c[np.isfinite(finite_c)]
                if kw.get("plotnonfinite") and finite_c.size:
                    # (points at non-finite positions kept, as matplotlib's plotnonfinite: their values in the scaling)
                    nrm.autoscale_None(finite_c)
                elif carr.size and not np.isfinite(vals).any():
                    # (every value left out: the norm autoscales as from matplotlib's wholly masked array, 0, its own
                    # adjustments too (TwoSlopeNorm's))
                    nrm.autoscale_None(np.array([0.0]))
                else:
                    nrm.autoscale_None(vals)
                # (the norm called even with no value left, as matplotlib draws: its refusal of vmin > vmax)
                t = nrm(vals)
                kept_alpha = alpha[np.array(keep, dtype=bool)] if per_point else alpha
                colors = [None] * n
                for i, v in zip(kept, _point_css(vals, t if vals.size else vals, _cmap_object(cmap or _default_cmap()),
                                                 kept_alpha)):
                    colors[i] = v
                value_array, mapped_by = carr, (nrm, _cmap_object(cmap or _default_cmap()))
                mapped_t, mapped_cm = (t if vals.size else vals), _cmap_object(cmap or _default_cmap())
                if per_point:
                    mapped_alpha, alpha = alpha, None
                clim = (nrm.vmin, nrm.vmax)
            else:
                # ('none' alone is no paint; inside a sequence it is transparent black, which an alpha paints, as
                # matplotlib's to_rgba_array reads them)
                colors = [("none" if isinstance(c, str) else _css_own_alpha((0.0, 0.0, 0.0, 0.0)))
                          if isinstance(v, str) and v.lower() == "none" else _css_own_alpha(v) for v in carr]
                # (an alpha per point: as many as the colors, or one color for them all, as matplotlib's to_rgba_array
                # checks it on the colors as given, before one is repeated for every point)
                # (the alpha checked first, as matplotlib's set_alpha: a number, else values in [0, 1]; then its count
                # against the colors: 'none' is none of them, a string array its names or gray levels one by one)
                from numbers import Real
                if alpha is not None and not isinstance(alpha, Real):
                    _scatter_pairs_refused(edgecolors, n)  # (the edges are taken before the alpha, as matplotlib's)
                    a_n = np.asarray(_alpha_checked(alpha)).size
                    k = 0 if isinstance(c, str) and c.lower() == "none" else len(_rgba_list(c))
                    if k != 1 and a_n != k:
                        raise ValueError("The number of colors must match the number of alpha values if there are more "
                                         "than one of each.")
                if not colors:
                    # (no colors at all (c=[]): no point painted, as matplotlib's empty facecolors; an edge color given
                    # still outlines each, unfilled)
                    # (edgecolors an array (an empty selection's colors with edges given): compared as a string
                    # only, as matplotlib's)
                    colors = [None if _no_edge(edgecolors) else "none"] * len(xs)
        # (a cycle color only when it is the points' color: not with colors
        # given or mapped, as matplotlib's)
        if colors is not None and color is None:
            first = next((v for v in colors if v is not None), None)
            col = first if first is not None else self._cycle()[0]
        else:
            col = self._color(color if color is not None else (c if isinstance(c, (str, tuple)) else None), True)
        # (where matplotlib's collection takes its edges: after c is parsed, the marker's warnings and the cycle's color
        # taken, before its alpha is checked)
        _scatter_pairs_refused(edgecolors, n)
        alpha = check_alpha(alpha)
        per_point_edges = late = None
        # (an edge per point read at the point's own index: points left out keep their places, as matplotlib's)
        edge0 = _scatter_edge(edgecolors, None, n)
        clear = None if _unfilled(marker) else clear
        if clear and isinstance(edge0, list):
            # (a 'none' in the edge list read, as the edges, at each point's own index)
            edge0 = [None if clear[i % len(clear)] else e for i, e in enumerate(edge0)]
        # (one edge color, transparent and kept so: a stroke of none, or none at all when it is several rows, as
        # matplotlib draws them)
        clear_all = bool(clear) and all(clear) and not isinstance(edge0, list) and (
            edge0 is not None or edgecolors is None)
        try:
            rows_n = len(_rgba_list(edgecolors)) if isinstance(edgecolors, (list, tuple)) else 1
        except (TypeError, ValueError):
            rows_n = 1
        # (edges matching the faces, drawn as strokes when asked for: edgecolors='face' given, or a width given with
        # the default edges, as matplotlib strokes each marker in its face color)
        lw_given = kw.get("linewidths", kw.get("linewidth")) is not None
        face_edges = not _unfilled(marker) and edge0 is None and (
            (isinstance(given_edgecolors, str) and given_edgecolors.lower() == "face")
            or (given_edgecolors is None and lw_given and rcParams.get("scatter.edgecolors", "face") == "face"))
        buffer_alpha = not isinstance(given_alpha, (list, tuple))  # (a list is copied when the points are made)
        if alpha is not None and not isinstance(alpha, (int, float)):
            # (an alpha per point with colors given: checked as matplotlib's set_alpha and to_rgba_array (the counts
            # of faces, then of edges), then each point's face and edge drawn with its alpha; an array or buffer read
            # at the first drawing and kept, as matplotlib reads it, a list as it was)
            import numpy as np
            a0 = _alpha_values(alpha)
            lo_a, hi_a = (math.nan, math.nan) if np.isnan(a0).any() else ((a0.min(), a0.max()) if a0.size else (0, 0))
            if a0.size and not (lo_a >= 0 and hi_a <= 1):
                raise ValueError("alpha must be between 0 and 1, inclusive, but min is %s, max is %s" % (lo_a, hi_a))
            k = _face_rows(c) if c is not None else 1
            if k != 1 and k != a0.size:
                raise ValueError("The number of colors must match the number of alpha values if there are more "
                                 "than one of each.")
            _edge_alpha_count(edgecolors, a0.size)
            src, base, edges0 = alpha, (colors if colors else [col]), edge0

            def paint(a):
                if not a.size:
                    return {}
                cols = [v if v is None or v == "none" else _css_with_alpha(v, float(a[i % a.size]))
                        for i, v in ((i, base[i % len(base)]) for i in range(len(xs)))]
                out = {"colors": cols}
                if edges0 is not None:
                    el = [None] if clear_all else edges0 if isinstance(edges0, list) else [edges0]
                    out["edgecolor"] = [None if el[i % len(el)] is None else
                                        _css_with_alpha(el[i % len(el)], float(a[i % a.size])) for i in range(len(xs))]
                elif face_edges:
                    out["edgecolor"] = list(cols)
                return out
            first = paint(a0)
            colors, per_point_edges = first.get("colors", colors), first.get("edgecolor")
            late = _drawn_once(lambda: paint(_alpha_values(src)), first) if buffer_alpha else None
            alpha = None
        elif mapped_alpha is not None:
            # (mapped colors with an alpha per point: faces and edges take each point's alpha, an array or buffer read
            # at the first drawing; every list one per point, those left out in their places, undrawn)
            src_m, el = given_alpha, (None if edge0 is None else [None] if clear_all
                                      else edge0 if isinstance(edge0, list) else [edge0])
            keep_np = np.array(kept_idx, dtype=int)

            def paint_m(ma):
                cols = [None] * len(xs)
                for i, v in zip(kept_idx, _mapped_css(mapped_t, mapped_cm, ma[keep_np] if ma.size == len(xs) else ma)):
                    cols[i] = v
                out = {"colors": cols}
                if el is not None:
                    out["edgecolor"] = [None if el[j % len(el)] is None else
                                        _css_with_alpha(el[j % len(el)], float(ma[j % ma.size]))
                                        for j in range(len(xs))]
                elif face_edges:
                    out["edgecolor"] = list(cols)
                return out
            first = paint_m(_alpha_values(mapped_alpha))
            colors, per_point_edges = first["colors"], first.get("edgecolor")
            if buffer_alpha:
                def read_m():
                    a_all = _alpha_values(src_m)
                    return paint_m(a_all if a_all.size == len(xs) else _alpha_values(mapped_alpha))
                late = read_m  # (mapped colors: the alphas read at every drawing, as matplotlib's)
        if alpha is not None:
            col, colors = _opaque(col), colors and [None if v is None else _opaque(v) for v in colors]
        if per_point_edges is None and face_edges:
            # (one alpha or none: the strokes are the faces' colors)
            per_point_edges = list(colors) if colors else [col] * len(xs)
        # (a negative size is kept as given (get_sizes) but its point not drawn: its radius NaN, as numpy's sqrt
        # gives matplotlib)
        def rad(v):
            v = float(v)
            return math.sqrt(v) * PT / 2 if v >= 0 else math.nan
        sizes = None
        if s is not None and not isinstance(s, (int, float)):
            sizes = [rad(v) for v in _list(s)]
        r = rad(36 if sizes is not None else s)
        lw = _scatter_lw(kw.get("linewidths", kw.get("linewidth")))
        p = Points(xs, ys, marker=marker, size=r, sizes=sizes, color=col, colors=colors, alpha=alpha,
                   label=label, edgecolor=per_point_edges if per_point_edges is not None else (
                       [None if e is None else _opaque(e) for e in edge0] if isinstance(edge0, list) and alpha is not None
                       # (no alpha: a transparent edge in the list, a 'none', is no stroke, as matplotlib's)
                       else [None if isinstance(e, str) and e.replace(" ", "").endswith(",0)") else e for e in edge0]
                       if isinstance(edge0, list) else _scatter_one_edge(edgecolors, alpha, n, clear_all, rows_n)),
                   late=late, **count, linewidth=lw)
        if clim is None:
            # (colors given, not mapped: a colormap, norm or limits given are ignored, with matplotlib 3.11.1's warning)
            extra = [k for k, v in (("cmap", cmap), ("norm", kw.get("norm")), ("vmin", vmin), ("vmax", vmax))
                     if v is not None]
            if extra:
                import warnings
                warnings.warn("No data for colormapping provided via 'c'. Parameters %s will be ignored"
                              % ", ".join("'%s'" % k for k in extra), UserWarning, stacklevel=2)
        art = _Artist(self._add(_zed(p, kw)), "collections.PathCollection")
        # (its alpha, a number, as a colorbar's extensions take it)
        art._alpha = alpha if isinstance(alpha, (int, float)) else None
        # (the colors as given (c, else color, else the cycle's as it was given: 'g' is (0, 0.5, 0), not its drawn
        # byte value), read by the getters)
        if c is not None and color is None:
            # (an array of strings as its strings, colors one by one, as matplotlib's to_rgba_array reads it)
            spec = c.tolist() if getattr(c, "dtype", None) is not None and c.dtype.kind in "US" and c.ndim else c
        elif color is not None:
            spec = color
        else:
            specs = self._style.get("_cycle_specs")
            spec = specs[(self._pi - 1) % len(specs)] if specs and self._pi else col
        _scatter_getters(art, given_xy, given_s, value_array, mapped_by, spec, given_alpha, edgecolors, marker,
                         bool(kw.get("plotnonfinite", False)), flat_s, clear,
                         _scatter_lw_each(kw.get("linewidths", kw.get("linewidth", kw.get("lw"))), n), pair_masked)
        _scatter_watch(p, art, drawn)
        # (one size that isn't finite or is negative: refused when drawn, as Matplotlib 3.11's drawing refuses it, only
        # for a circle ('o', '.') of one face color, one edge color (the getters' counts: its own or the face's) and one
        # width; another marker, a hollow one, no face, no edge, or several colors, edges or widths draw nothing instead
        # (black-box))
        if marker in ("o", ".") and not hollow and not isinstance(lw, list):
            try:
                p.options["finite_size"] = len(art.get_facecolors()) == 1 and len(art.get_edgecolors()) == 1
            except Exception:
                pass
        if kept_idx is not None and len(kept_idx) < len(given_xy) and (
                isinstance(p.options.get("edgecolor"), list) or late is not None or mapped_alpha is not None):
            # (points left out of a mapped scatter, with an edge or an alpha per point: new offsets draw every row, and
            # matplotlib then outlines a left-out point in its own edge color over a transparent face, which isn't drawn
            # here (the point has no face color); refused rather than drawn wrong)
            made, inner = art._offsets, p._refresh

            def refresh_kept_only():
                if art._offsets is not made:
                    raise NotImplementedError("scatter(): after set_offsets, a mapped scatter with points left out and "
                                              "an edge color or alpha for each point isn't drawn by Sagebrush yet")
                inner()
            p._refresh = refresh_kept_only
        if clim is not None:
            # (colored by values: a mappable, for colorbar)
            art.cmap, art._clim, art._ax, art.norm = (cmap or _default_cmap()), clim, self, nrm
            # (the norm's bounds as they are now, as matplotlib's get_clim reads its norm)
            art.get_clim = lambda: (art.norm.vmin, art.norm.vmax)
            art.get_cmap = lambda: _cmap_object(art.cmap)

            def recolor(vlo, vhi):
                # (its faces, and the edges that are their colors, between other limits)
                nonlocal mapped_t
                mapped_t = art.norm(vals)
                if late is not None:
                    return  # (painted as it is drawn)
                was = p.options["colors"]
                new = dict(zip(kept, [v if alpha is None else _opaque(v) for v in
                                      _point_css(vals, mapped_t, mapped_cm, kept_alpha)])) if mapped_alpha is None \
                    else dict(enumerate(paint_m(_alpha_values(mapped_alpha))["colors"]))
                p.options["colors"] = [new.get(i, v) for i, v in enumerate(was)]
                if face_edges and isinstance(p.options.get("edgecolor"), list):
                    p.options["edgecolor"] = list(p.options["colors"])
            if vals.size:
                art._recolor = recolor
                _watch_norm(art, p, nrm)
        else:
            # (colors given: the colormap the default was when the points were made, a cmap given ignored, as
            # matplotlib's collection keeps it)
            art.get_clim = lambda: (None, None)
            cm0 = _default_cmap()
            art.get_cmap = lambda: _cmap_object(cm0)
        return art

    def bar(self, x, height, width=0.8, bottom=None, align="center", color=None, label=None,
            edgecolor=None, tick_label=None, alpha=None, **kw):
        """Vertical bars, height high from bottom, at x (numbers or categories).  Returns the
        matplotlib.container.BarContainer of their Rectangles, as matplotlib's."""
        return _bars_mod().bar_draw(self, False, x, height, width, bottom, align, color, label, edgecolor, tick_label,
                                    alpha, kw)

    def barh(self, y, width, height=0.8, left=None, color=None, label=None, edgecolor=None, alpha=None, **kw):
        """Horizontal bars, width long from left, at y (numbers or categories).  Returns the
        matplotlib.container.BarContainer of their Rectangles, as matplotlib's."""
        align, tick_label = kw.pop("align", "center"), kw.pop("tick_label", None)
        return _bars_mod().bar_draw(self, True, y, width, height, left, align, color, label, edgecolor, tick_label,
                                    alpha, kw)

    def hist(self, x, bins=10, range=None, density=False, color=None, alpha=None, label=None,
             edgecolor=None, histtype="bar", cumulative=False, weights=None, **kw):
        data, pyplot = kw.pop("data", None), kw.pop("_pyplot", False)
        if data is not None:
            # (matplotlib's _preprocess_data: x and weights by their names in data, x's the label unless one is given)
            name, named = x, lambda v: _in_data(data, v)
            x, weights = named(x), named(weights)
            if label is None and not pyplot:
                label = getattr(x, "name", name if isinstance(name, str) else None)
        bottom, align, orientation, rwidth, log, stacked = (kw.pop(k, v) for k, v in (
            ("bottom", None), ("align", "mid"), ("orientation", "vertical"), ("rwidth", None), ("log", False), ("stacked", False)))
        if histtype not in ("bar", "barstacked", "step", "stepfilled"):
            raise ValueError("%r is not a valid value for histtype. Supported values are 'bar', 'barstacked', 'step', "
                             "'stepfilled'" % (histtype,))
        if align not in ("left", "mid", "right"):
            raise ValueError("%r is not a valid value for align. Supported values are 'left', 'mid', 'right'" % (align,))
        if orientation not in ("vertical", "horizontal"):
            raise ValueError("%r is not a valid value for orientation. Supported values are 'horizontal', 'vertical'"
                             % (orientation,))
        given = {} if edgecolor is None else {"edgecolor": edgecolor}
        if alpha is not None:
            given["alpha"] = alpha
        kw = _hist_props({**kw, **given}, histtype.startswith("step"))
        # (where the bars or steps are: bottom, one for all or one a bin; align, the bins' middles or an end;
        # orientation; rwidth, the bars' share of their bins)
        place = {"bottom": bottom, "align": {"left": 0.0, "mid": 0.5, "right": 1.0}[align],
                 "flat": orientation == "horizontal", "rwidth": rwidth,
                 "log": log, "stacked": stacked or histtype == "barstacked"}
        if label is not None:
            # (matplotlib's np.atleast_1d(np.asarray(label, str)): one label a dataset, each a string)
            # (as np.asarray reads it: a NumPy array by its dimensions; any other object with a length and
            # items (a list, a UserList, an array.array, a list subclass whatever its attributes) a sequence;
            # a string, a dict, a number or anything else one label)
            if isinstance(label, (str, bytes)):
                many = False
            elif type(label).__name__ == "ndarray":
                many = label.ndim >= 1
            else:
                # (np.asarray asks PySequence_Check: the C mappings, a dict (or a subclass) and a mappingproxy,
                # are one object, their str the label; a mapping class written in Python, a UserDict or a
                # ChainMap, is a sequence of its keys)
                import types
                many = (hasattr(label, "__len__") and hasattr(label, "__getitem__")
                        and not isinstance(label, (dict, types.MappingProxyType)))
            label = [str(v) for v in label] if many else [str(label)]
        sets = _hist_datasets(x)
        if sets == []:
            sets = [[]]  # (a 2-D array without columns: one empty dataset, as matplotlib's)
        if sets is not None and len(sets) > 1:
            return self._hist_many(sets, bins, range, density, cumulative, weights, color, label,
                                   histtype, stacked or histtype == "barstacked", kw, place)
        if sets is not None:
            # (one dataset in a list, as matplotlib's [[...]]: its weights unwrapped by _hist_weights)
            x = sets[0]
        col, = self._hist_colors(color, 1)
        counts, edges = self._hist_counts(x, bins, range, density, cumulative, weights)
        same, style = _style_cycles(kw)
        drawn = self._hist_draw(counts, edges, col, label[0] if label else None, histtype, {**same, **style(0)}, place)
        import sys
        np = sys.modules.get("numpy")
        if np is not None:  # as matplotlib: arrays (without making numpy a dependency)
            counts, edges = np.array(counts), np.array(edges)
        # (a step's Polygon in a list, or the bars, matplotlib's BarContainer of Rectangles)
        return counts, edges, [drawn] if drawn else _bars_mod()._hist_artist(self._prims[-1])

    def _hist_colors(self, color, nx):
        """a histogram's nx datasets' colors: color= as matplotlib reads it (one for all or one each), else the next
        nx of the lines' cycle, taken whatever facecolor= says"""
        if color is None:
            return [_color_spec(self._color()) for _ in builtin_range(nx)]
        cols = _rgba_rows(color)
        # (a "none" stays no color whatever the alpha, as bar's here)
        if _none_color(color):
            cols = ["none"]
        elif not isinstance(color, str):
            given = color.tolist() if hasattr(color, "tolist") else list(color)
            if len(given) == len(cols):
                cols = ["none" if _none_color(g) else c for g, c in zip(given, cols)]
        if len(cols) == 1:
            try:
                _to_rgba(color)
                cols *= nx  # (one color, not a list of one)
            except (ValueError, TypeError):
                pass
        if len(cols) != nx:
            raise ValueError("The 'color' keyword argument must have one color per dataset, but %d datasets "
                             "and %d colors were provided" % (nx, len(cols)))
        return cols

    def _hist_draw(self, counts, edges, col, label, histtype, style, place, rects=None, base=None, first=True):
        """a histogram's bars (rects as (x, y, width, height), the full bins unless given), its step outline, or
        its filled step (stepfilled); base: the heights a stacked step stands on (the previous dataset's tops); col
        its color, style its own keywords (_hist_props' names, _style_cycles' values), place where it is; first: whether
        this is the first dataset"""
        nb = len(counts)
        flat, floor = place["flat"], _hist_bottom(place["bottom"], nb)
        if place["log"]:
            self.set_xscale("log") if flat else self.set_yscale("log")
        if histtype in ("step", "stepfilled"):
            if place["bottom"] is not None:
                counts = [a + b for a, b in zip(counts, floor)]
                base = [a + b for a, b in zip(base, floor)] if base else floor
            if place["align"] != 0.5 and nb:
                # (the whole outline moved by half of the first bin, as matplotlib's)
                by = (place["align"] - 0.5) * (edges[1] - edges[0])
                edges = [e + by for e in edges]
            # (matplotlib's step path: from the base at the first edge, along the tops, down to the base at the
            # last; a filled step closes back along the base)
            base = base or [0.0] * nb
            xs, ys = [edges[0]], [base[0] if nb else 0.0]
            for i in builtin_range(nb):
                xs += [edges[i], edges[i + 1]]
                ys += [counts[i], counts[i]]
            xs.append(edges[-1])
            ys.append(base[-1] if nb else 0.0)
            step = histtype == "step"
            if not step:
                for i in builtin_range(nb - 1, 0, -1):
                    xs += [edges[i], edges[i]]
                    ys += [base[i], base[i - 1]]
            # (a matplotlib.patches.Polygon, as matplotlib's: a step's not filled, open, above filled ones, its edge in
            # the dataset's color unless one is given; the other keywords set on it)
            if flat:
                xs, ys = ys, xs
            p = _patches_mod().Polygon(list(zip(xs, ys)), closed=not step, facecolor=col, fill=not step, label=label,
                                       edgecolor=col if step else None, zorder=2 if step else None)
            p._set_props(style)
            prim = _patch_prim(p, p._face_default)
            p._prim, prim._patch, p.axes = self._add(prim), p, self
        else:
            if rects is None:
                if place.get("stacked") and place["bottom"] is not None:
                    # (one stacked dataset ends at its counts, not at them over bottom, as matplotlib's)
                    counts = [a - b for a, b in zip(counts, floor)]
                share = _hist_share(1.0 if place["rwidth"] is None else place["rwidth"], nb)
                rects = _bars_mod()._hist_boxes(edges, place["align"], share, 1, 0, floor, counts)
            if flat:
                rects = [(y, x, h, w) for x, y, w, h in rects]
            # (matplotlib's: the label on the first bar, and a BarContainer)
            face, edge, alpha = style.get("facecolor", col), style.get("edgecolor"), style.get("alpha")
            if face is None:
                face = rcParams["patch.facecolor"]
            fill = bool(style.get("fill", True))
            line = edge
            if line is None and (not fill or rcParams["patch.force_edgecolor"]):
                line = rcParams["patch.edgecolor"]
            width = style.get("linewidth")
            width = None if width is None else float(width)
            opts = _bar_edges(line, {"linewidth": width}, alpha)
            if _none_color(face) or not fill:
                css = "none"
            else:
                css = to_color(face) if alpha is None else _opaque(to_color(face))
            for name, option in (("visible", "hidden"), ("clip_on", "clip"), ("zorder", "zorder")):
                if name in style:
                    v = style[name]
                    opts[option] = not v if option == "hidden" else bool(v) if option == "clip" else v
            p = None
            prim = Rects(_bars_mod()._bar_drawn(rects), color=css, alpha=alpha, label=label,
                         legend_role="both" if label is not None else "container", **opts)
            prim._mpl_bars = True
            self._add(prim)
            # (a bar's length is its data value)
            c = _bars_mod()._bar_container(
                self, prim, rects, flat, [face], None if edge is None else [edge], [width], alpha,
                None if label is None else [label] + ["_nolegend_"] * (nb - 1), [r[2 if flat else 3] for r in rects],
                None, style)
            self._hold_container(c, prim)
        self._opts.setdefault("_barsh" if flat else "_bars", True)
        sticky = "_xsticky" if flat else "_ysticky"
        if p is not None:
            self._opts.setdefault(sticky, []).append(0.0)
        elif first:
            # (each bar's base a sticky value, as bar's; those of the datasets after the first aren't, as matplotlib's
            # hist)
            prim._sticky_of = sticky, [float(r[0 if flat else 1]) for r in rects]
            self._opts.setdefault(sticky, []).extend(prim._sticky_of[1])
        return p

    def _hist_many(self, sets, bins, range, density, cumulative, weights, color, label, histtype, stacked, kw,
                   place):
        """several datasets in one hist, as matplotlib's (ported from Matplotlib 3.11.1's Axes.hist, matplotlib
        License; NOTICE.md): one set of bins from all of them, each counted over those edges (its own density
        unless stacked), stacked as running sums; bars side by side in 0.8 of a bin, or stacked; a step outline
        each.  Returns the counts (one row a dataset), the edges and a list of the BarContainers."""
        import numbers
        nx = len(sets)
        wsets = [None] * nx if weights is None else (_hist_datasets(weights) or [weights])
        if len(wsets) != nx or any(w is not None and len(_list(w)) != len(_list(xi)) for xi, w in zip(sets, wsets)):
            raise ValueError("weights should have the same shape as x")
        cols = self._hist_colors(color, nx)
        # (the bins from every dataset together; with no values at all, the first one's, from the range)
        f32 = all(_hist_is_f32(xi) for xi in sets)
        if any(len(_list(xi)) for xi in sets):
            joined = [v for xi in sets for v in (xi.tolist() if hasattr(xi, "tolist") else list(xi))]
            if f32:
                import numpy as np
                joined = np.array(joined, dtype="float32")
            # (matplotlib's range ends are the datasets' own minimum and maximum, the first found on a tie: when
            # both are float32 values, NumPy's linspace runs in float32 even over float64 data)
            ends32 = None
            if range is None and isinstance(bins, int):
                lo = hi = None
                for xi in sets:
                    vals = [v for v in _list(xi) if v == v]
                    if vals:
                        a, b = min(vals), max(vals)
                        if lo is None or a < lo[0]:
                            lo = (a, _hist_is_f32(xi))
                        if hi is None or b > hi[0]:
                            hi = (b, _hist_is_f32(xi))
                ends32 = lo is not None and lo[1] and hi[1]
            _, edges = self._hist_counts(joined, bins, range, False, False, None, ends32=ends32)
        else:
            _, edges = self._hist_counts(sets[0], bins, range, False, False, None)
        e32 = f32 and isinstance(bins, int) or str(getattr(bins, "dtype", "")) == "float32"
        # (integer edges given: each dataset counted over them as given, as matplotlib passes them to NumPy, whose
        # array of them (its integer type) makes a density's widths)
        given = edges
        if not isinstance(bins, (int, str)):
            raw = bins.tolist() if hasattr(bins, "tolist") else list(bins)
            if raw and all(isinstance(b, int) for b in raw):
                given = bins
        tops = [self._hist_counts(xi, given, None, density and not stacked, False, wi, edges32=e32)[0]
                for xi, wi in zip(sets, wsets)]
        nb = len(edges) - 1
        widths = [edges[i + 1] - edges[i] for i in builtin_range(nb)]
        if stacked:
            for k in builtin_range(1, nx):
                tops[k] = [a + b for a, b in zip(tops[k - 1], tops[k])]
            if density:
                total = _pairwise_sum(tops[-1], float)
                # (matplotlib's (tops / widths) / total: two divisions over the whole 2-D array)
                flat = _hist_divide([c for row in tops for c in row], widths * nx)
                flat = _hist_divide(flat, [total] * len(flat))
                tops = [flat[k * nb:(k + 1) * nb] for k in builtin_range(nx)]
        if cumulative:
            back = isinstance(cumulative, numbers.Number) and cumulative < 0
            order = builtin_range(nb - 1, -1, -1) if back else builtin_range(nb)
            for k, row in enumerate(tops):
                shares = [c * widths[i] for i, c in enumerate(row)] if density else row
                acc, out = 0.0, [0.0] * nb
                for i in order:
                    acc += shares[i]
                    out[i] = acc
                tops[k] = out
        labels = label or []
        prims = []
        same, style = _style_cycles(kw)
        if histtype == "step" or histtype == "stepfilled":
            # (drawn last dataset first, as matplotlib's; returned in order; a stacked one on the one before)
            for k in builtin_range(nx - 1, -1, -1):
                prims.append([self._hist_draw(tops[k], edges, cols[k], labels[k] if k < len(labels) else None, histtype,
                                              {**same, **style(k)}, place, base=tops[k - 1] if stacked and k else None)])
            prims.reverse()
            import numpy as np
            return np.array(tops, dtype=float), np.array(edges, dtype=float), prims
        else:
            share = _hist_share(1.0 if stacked else 0.8, nb) if place["rwidth"] is None else _hist_share(place["rwidth"], nb)
            at, floor = place["align"], _hist_bottom(place["bottom"], nb)
            bottom = [float(v) for v in floor]
            for k in builtin_range(nx):
                if stacked:
                    rects = _bars_mod()._hist_boxes(edges, at, share, 1, 0, bottom,
                                                    [t - b for t, b in zip(tops[k], bottom)])
                    bottom = tops[k]
                else:
                    rects = _bars_mod()._hist_boxes(edges, at, share, nx, k, bottom, tops[k])
                self._hist_draw(tops[k], edges, cols[k], labels[k] if k < len(labels) else None, histtype,
                                {**same, **style(k)}, place, rects, first=k == 0)
                prims.append(self._prims[-1])
        import numpy as np
        return np.array(tops, dtype=float), np.array(edges, dtype=float), _bars_mod()._BarContainers(
            _bars_mod()._hist_artist(q) for q in prims)

    def _hist_counts(self, x, bins, range, density, cumulative, weights, edges32=False, ends32=None):
        """one dataset's counts and its bins, as NumPy's histogram makes them under matplotlib; edges32: the
        edges given are a float32 array's (a density's widths their float32 differences); ends32: the range's
        ends are float32 values, so a bin count's edges are made in float32 whatever the data's type"""
        # (a NaN is dropped with its weight, as matplotlib's: each value keeps its own weight; the values are read
        # in place, no list of the kept ones, so a long sample needs no more memory than before)
        data = _list(x)
        ws, wkind, wrap = _hist_weights(weights, len(data))
        # (float32 data: NumPy's edges for a bin count are float32 and the bin index is found in float32, from the
        # data's own limits, or with an explicit range in double from the float32 offset)
        f32 = _hist_is_f32(x)
        if ends32 is None and range is not None:
            # (range ends given as float32 values: NumPy's linspace runs in float32, whatever the data's type)
            ends32 = all(str(getattr(r, "dtype", "")) == "float32" for r in range)
        # (the edges' arithmetic, and the bin index's: float32 only for float32 data)
        ekind = "f32data" if ends32 or f32 and range is None else "f32range" if f32 else None
        kind = ("f32data" if range is None or ends32 else "f32range") if f32 else "f32ends" if ends32 else None
        lo = hi = None
        iwidths = None
        for v in data:
            if v == v:
                lo = v if lo is None or v < lo else lo
                hi = v if hi is None or v > hi else hi
        if isinstance(bins, int):
            # (NumPy's checks of a bin count's range, in its order: matplotlib passes it the data's range)
            if range is None and lo is None and data:
                raise ValueError("autodetected range of [nan, nan] is not finite")
            if range is not None:
                if range[0] > range[1]:
                    raise ValueError("max must be larger than min in range parameter.")
                if not (math.isfinite(range[0]) and math.isfinite(range[1])):
                    raise ValueError("supplied range of [%s, %s] is not finite" % (range[0], range[1]))
            elif lo is not None and not (math.isfinite(lo) and math.isfinite(hi)):
                raise ValueError("supplied range of [%s, %s] is not finite" % (float(lo), float(hi)))
            if bins < 1:
                raise ValueError("`bins` must be positive, when an integer")
        lo, hi = (float(lo), float(hi)) if range is None and lo is not None else (range or (0.0, 1.0))
        if hi == lo:
            lo, hi = lo - 0.5, hi + 0.5
            if ekind == "f32data":
                lo, hi = _f32(lo), _f32(hi)
        if isinstance(bins, int):
            # (NumPy's linspace edges, the last exactly hi, so the largest value is counted)
            edges = _linspace_edges(float(lo), float(hi), bins, ekind)
            # (values kept between the range's own ends, not the edges: an overflowing range's first edge is NaN)
            first, last = (_f32(lo), _f32(hi)) if f32 else (float(lo), float(hi))
        else:
            raw = bins.tolist() if hasattr(bins, "tolist") else list(bins)
            # (compared as NumPy's array of them: integers exactly, a mix with floats as floats)
            cmp = raw if all(isinstance(b, int) for b in raw) else [float(b) for b in raw]
            if any(cmp[i] > cmp[i + 1] for i in builtin_range(len(cmp) - 1)):
                raise ValueError("`bins` must increase monotonically, when an array")
            edges = [float(b) for b in raw]
            first, last = (edges[0], edges[-1]) if edges else (0.0, 0.0)
            # (integer edges' widths as NumPy's diff of their integer array: exact, wrapped to its type, so adjacent
            # integers past 2**53 are 1 apart. Python ints (and bools) are NumPy's: int64's, else uint64's when all
            # are past int64, floats for a mix of the two, objects (exact) when one fits neither)
            dt = getattr(bins, "dtype", None)
            if cmp is raw and raw:
                if dt is not None:
                    ibits = (8 * dt.itemsize, dt.kind == "i") if dt.kind in "iu" else (0, False) if dt.kind in "bO" else None
                else:
                    kinds = {"i" if -2 ** 63 <= b < 2 ** 63 else "u" if 0 <= b < 2 ** 64 else "O" for b in raw}
                    ibits = (0, False) if "O" in kinds else (64, True) if kinds == {"i"} else (64, False) if kinds == {"u"} else None
                if ibits is not None:
                    iw = [raw[i + 1] - raw[i] for i in builtin_range(len(raw) - 1)]
                    if ibits[0]:
                        m = 1 << ibits[0]
                        iw = [d % m for d in iw]
                        iw = [d - m if ibits[1] and d >= m >> 1 else d for d in iw]
                    iwidths = [float(d) for d in iw]
        nb = max(len(edges) - 1, 0)

        def place(v):
            # (a value's bin, or None outside: NumPy's index for a bin count, its search over given edges)
            v = float(v)  # (compared as a float, as matplotlib's: an int past 2**53 rounds as NumPy rounds it)
            if nb == 0 or v != v or v < first or v > last:
                return None
            return _uniform_bin(v, edges, nb, float(lo), float(hi), kind) if isinstance(bins, int) else _bisect(edges, v)
        if ws is not None and not isinstance(bins, int):
            # (weights over bins given as edges: NumPy's sums of the weights in value order, in the weights' own
            # type, differenced at the edges, so a small weight beside a large one is lost as NumPy loses it)
            counts = _hist_cumulative_sums(data, ws, wkind, wrap, edges)
        elif ws is not None:
            # (over a bin count: NumPy's sums of doubles in blocks of 65536, added into counts of the weights' type)
            counts = _hist_block_sums(data, ws, wkind, wrap, nb, place)
        else:
            counts = [0.0] * nb
            for v in data:
                k = place(v)
                if k is not None:
                    counts[k] += 1.0
        if density:
            # (as NumPy's: count / width / total, in that order, so no product under- or overflows; a zero width or
            # total is IEEE's inf or nan, reported under np.seterr as NumPy's two array divisions report it)
            # (the total as NumPy's sum of its counts: exact for integers, else its pairwise sum, in float32 for
            # float32 weights; the widths are float32 differences for float32 edges, divided by in double)
            if wkind == "i":
                total = wrap.total(sum(counts))
            else:
                total = _pairwise_sum(counts, _f32 if wkind == "f4" else float)
            w32 = f32 and isinstance(bins, int) or edges32 or str(getattr(bins, "dtype", "")) == "float32"
            width = (lambda i: _f32(edges[i + 1] - edges[i])) if w32 else (lambda i: edges[i + 1] - edges[i])
            if iwidths is not None:
                width = iwidths.__getitem__
            counts = _hist_divide([float(c) for c in counts], [width(i) for i in builtin_range(nb)], numpy=True)
            counts = _hist_divide(counts, [float(total)] * nb, numpy=True)
        counts = [float(c) for c in counts]  # (floats, as matplotlib's: integer weights' counts too)
        if cumulative:
            # (as matplotlib: a density is accumulated as each bin's share, so the last is 1; a number below 0 sums
            # from the right, anything else true from the left)
            import numbers
            # (the widths of matplotlib's returned edges, which are floats: integer edges' too)
            shares = [c * (edges[i + 1] - edges[i]) for i, c in enumerate(counts)] if density else counts
            back = isinstance(cumulative, numbers.Number) and cumulative < 0
            order = builtin_range(nb - 1, -1, -1) if back else builtin_range(nb)
            acc, counts = 0.0, [0.0] * nb
            for i in order:
                acc += shares[i]
                counts[i] = acc
        return counts, edges

    def fill_between(self, x, y1, y2=0, alpha=None, color=None, label=None, where=None, interpolate=False, step=None,
                     **kw):
        """The area between the curves (x, y1) and (x, y2), as matplotlib's: y1 and y2 arrays of x's length or
        single values; where a mask of x's length (the polygons are its runs of True, a point not finite left out
        too); interpolate ends each polygon at the curves' crossing; step 'pre', 'post' or 'mid' fills a step
        function. Returns the collection of the polygons (get_paths).

        EXAMPLES::

            sage: import matplotlib.pyplot as plt
            sage: fig, ax = plt.subplots()
            sage: [p.vertices.tolist() for p in ax.fill_between([0, 1, 2, 3], [1, 1, 1, 1], where=[1, 1, 0, 0]).get_paths()]
            [[[0.0, 0.0], [0.0, 1.0], [1.0, 1.0], [1.0, 0.0], [1.0, 0.0], [0.0, 0.0], [0.0, 0.0]]]
        """
        rings, data_bbox, points = _fill_between_rings(x, y1, y2, where, interpolate, step)
        xs = [v[0] for r in rings for v in r]
        ys = [v[1] for r in rings for v in r]
        starts, at = [], 0
        for r in rings:
            starts.append(at)
            at += len(r)
        # (opaque unless alpha is given, as matplotlib's)
        col = self._color(color if color is not None else kw.get("facecolor"), True)
        p = Polygon(xs, ys, color=col if alpha is None else _opaque(col), alpha=alpha, label=label, rings=starts,
                    data_bbox=data_bbox)
        # (a log axis's limits from the points filled, not the polygons' crossings, as matplotlib's data limits)
        p._plotted_xs, p._plotted_ys = points
        p._collection = True
        # (the color as given, for a legend handle's getters: exact, not read back from its CSS)
        given = color if color is not None else kw.get("facecolor")
        if given is not None:
            import numpy as np
            g = _given_rgba(given)
            # (numpy floats, as a collection's facecolors are an array)
            p.options["face_given"] = tuple(np.float64(v) for v in g) if isinstance(g, tuple) else g
        a = _FillBetween(self._add(_zed(p, kw)), "collections.FillBetweenPolyCollection")
        a._rings = rings
        return a

    def add_patch(self, p):
        """Draw a matplotlib.patches shape (Rectangle, Circle, Ellipse,
        Polygon) as a filled polygon, as matplotlib's defaults: C0 and no
        visible edge, unless edgecolor is given or fill=False (a black edge).
        Returns the patch.

        EXAMPLES::

            sage: import matplotlib.pyplot as plt
            sage: from matplotlib.patches import Rectangle, Circle
            sage: fig, ax = plt.subplots()
            sage: print(ax.add_patch(Rectangle((0, 0), 2, 1, facecolor='orange', edgecolor='k')))
            Rectangle(xy=(0, 0), width=2, height=1, angle=0)
            sage: print(ax.add_patch(Circle((1, 1), 0.5, fill=False)))
            Circle(xy=(1, 1), radius=0.5)
        """
        from matplotlib.patches import FancyArrowPatch
        if isinstance(p, FancyArrowPatch):
            return p._added(self)
        if p.axes is not None and p.axes is not self and (getattr(p, "_bar", None) is not None or
                                                          any(q is getattr(p, "_prim", None) for q in p.axes._prims)):
            # (drawn by another Axes already: matplotlib's errors)
            if p.axes.figure is not self.figure:
                raise RuntimeError("Can not put single artist in more than one figure")
            raise ValueError("Can not reset the Axes. You are probably trying to reuse an artist in more than one Axes "
                             "which is not supported")
        p._prim = self._add(_patch_prim(p, p._face_default), request=False)
        p._prim._patch = p  # (Axes.patches' from the shapes drawn: none kept once cleared)
        if not p.get_visible():
            p._prim.options["hidden"] = True
        p.axes = self
        if p.__dict__.get("_sticky") is not None:  # (a bar removed before)
            self._opts.setdefault(p._sticky[0], []).append(p._sticky[1])
            p._sticky = None
        if hasattr(p, "_live"):
            p._live()
        return p

    def add_artist(self, a):
        """A matplotlib.text.Text drawn in this Axes, as ax.text draws one (its coordinates transData or transAxes,
        its box, rotation, zorder, clipping), and drawn again as it is when the figure is (its draw(), which a subclass
        may use to place it then, as networkx's edge labels do); returns it."""
        from matplotlib.text import Text
        if not isinstance(a, Text):
            raise NotImplementedError("add_artist: Sagebrush's matplotlib adds a Text, not a %s" % type(a).__name__)
        t = a._transform
        if t is not None and t is not self.transData and not getattr(t, "_axes_fraction", False):
            raise NotImplementedError("add_artist: a text in coordinates other than transData or transAxes is not in Sagebrush yet")
        kw = {"bbox": a._bbox, "clip_on": a._clip_on, "zorder": a._zorder}
        art = self.text(a._x, a._y, a.get_text(), fontsize=a._size, color=a._color, ha=a._ha, va=a._va, rotation=a._rotation,
                        transform=t if t is not self.transData else None, weight=a._weight, **kw)
        a._prim, a.axes = art._prim, self
        a._prim.options["alpha"] = None if a._alpha is None else float(a._alpha)
        a._prim.options["hidden"] = not a._visible or not a.get_text()
        a._prim.options["color"] = a._drawn_color()
        self.__dict__.setdefault("_live_artists", []).append(a)
        return a

    def get_figure(self, root=False):
        """The figure this Axes is in, as matplotlib's Axes.get_figure."""
        return self.figure

    def add_collection(self, collection, autolim=True):
        """A matplotlib.collections LineCollection drawn in this Axes, its segments counting for the data limits
        unless autolim is False, labelled '_child<n>' if it has no label, as matplotlib's add_collection; returns it.
        An artist already in another Axes is matplotlib's ValueError."""
        from matplotlib.collections import LineCollection, PathCollection
        if not isinstance(collection, (LineCollection, PathCollection)):
            raise NotImplementedError("add_collection: Sagebrush's matplotlib adds a LineCollection, not a %s" % type(collection).__name__)
        _claim(collection, self)
        if not collection.get_label():
            collection.set_label(self._child())
        if isinstance(collection, PathCollection):
            return collection  # (an empty one: nothing to draw)
        if collection.axes is self and collection._prims and collection._prims[0] in self._prims:
            return collection  # (added again to the same Axes: as matplotlib's, nothing new is drawn)
        n, prims = collection._n, collection._prims
        for p in prims[:n]:
            if autolim:
                self._add(p)
            else:
                p.options["nolimits"] = True  # (drawn, not in the data limits)
                self._prims.append(p)
        self._prims += prims[n:]
        self._lcx += len(prims) - 1
        return collection

    def update_datalim(self, xys, updatex=True, updatey=True):
        """The data limits widened to take in the points xys on the axes updatex and updatey name, as matplotlib's:
        the view moves only when autoscaling is asked for (autoscale_view, or new data), on those axes."""
        import numpy as np
        a = np.asarray(xys, dtype=float).reshape(-1, 2)
        pts = [(x, y) for x, y in a.tolist() if math.isfinite(x) and math.isfinite(y)]
        if not pts or not (updatex or updatey):
            return
        pend = self.__dict__.setdefault("_pending_lim", {"x": [], "y": []})
        if updatex:
            pend["x"] += [x for x, _ in pts]
        if updatey:
            pend["y"] += [y for _, y in pts]
        # (an axis still to autoscale from data added before (matplotlib's stale view) takes them in then)
        stale = self.__dict__.get("_stale_view", set())
        if stale:
            self._flush_datalim("x" in stale, "y" in stale)

    def _flush_datalim(self, scalex=True, scaley=True):
        # (the data limits update_datalim widened, put where autoscaling sees them on the axes now asked to autoscale)
        pend = self.__dict__.get("_pending_lim")
        if not pend:
            return
        xs = pend["x"] if scalex else []
        ys = pend["y"] if scaley else []
        if xs or ys:
            self._prims.append(_DataLim(xs, ys))
            for a, vals in (("x", xs), ("y", ys)):
                if vals:
                    for ax in self._group(a):
                        ax._opts.pop("_" + a + "view", None)
                        ax._opts.pop("_" + a + "view_auto", None)
        if scalex:
            pend["x"] = []
        if scaley:
            pend["y"] = []

    def autoscale_view(self, tight=None, scalex=True, scaley=True):
        """As matplotlib's: the view autoscaled to the data limits on the axes scalex and scaley name (here when the
        figure is drawn); limits set stay; tight= changes nothing here, as matplotlib's autoscaled view keeps its
        margins."""
        self._flush_datalim(scalex, scaley)
        axes = [a for a, scale in (("x", scalex), ("y", scaley)) if scale and self._autoscale_on(a)]
        if axes:
            # (setting an axis' new limits reads the view, so an autoscale pending on the other axis is taken too, as
            # matplotlib's set_xbound: autoscale(False) next keeps both)
            asked = {a: self._pending(a) for a in axes}
            self._xlim()
            for a in axes:
                # (now, whether or not data asked, so that autoscaling turned off next keeps it)
                if not asked[a]:
                    self.autoscale(True, axis=a)
                self._opts.pop("_" + a + "view_auto", None)  # (a view set, not one still to be made)
                self._stale(a)
                self._settle(a)
        stale = self.__dict__.get("_stale_view", set())
        if scalex:
            stale.discard("x")
        if scaley:
            stale.discard("y")

    @property
    def axison(self):
        """Whether the Axes' decorations are shown, as matplotlib's: False once set_axis_off (axis('off')), True again
        after set_axis_on or cla, whatever a pie hid itself."""
        return self._opts.get("_axison", True)

    def arrow(self, x, y, dx, dy, **kwargs):
        """An arrow from (x, y) to (x + dx, y + dy): a matplotlib.patches.FancyArrow
        (width, length_includes_head, head_width, head_length, shape, overhang,
        head_starts_at_zero; color, facecolor, edgecolor, fill, alpha, linewidth,
        label), added as add_patch adds it.  Returns it.

        EXAMPLES::

            sage: import matplotlib.pyplot as plt
            sage: fig, ax = plt.subplots()
            sage: a = ax.arrow(0, 0, 1, 1, width=0.05)
            sage: a.get_path().codes.tolist()
            [1, 2, 2, 2, 2, 2, 2, 79]
        """
        from matplotlib.patches import FancyArrow
        return self.add_patch(FancyArrow(x, y, dx, dy, **kwargs))

    def table(self, cellText=None, cellColours=None, cellLoc="right", colWidths=None, rowLabels=None, rowColours=None,
              rowLoc="left", colLabels=None, colColours=None, colLoc="center", loc="bottom", bbox=None,
              edges="closed", **kwargs):
        """A table of cellText (or cellColours) rows on the Axes, placed by loc
        or in bbox [xmin, ymin, width, height] (axes coordinates): a
        matplotlib.table.Table, its cells table[row, col].  See
        matplotlib.table.table.

        EXAMPLES::

            sage: import matplotlib.pyplot as plt
            sage: fig, ax = plt.subplots()
            sage: t = ax.table(cellText=[['1', '2']], colLabels=['a', 'b'], loc='center')
            sage: sorted(t.get_celld())
            [(0, 0), (0, 1), (1, 0), (1, 1)]
        """
        from matplotlib.table import table
        return table(self, cellText, cellColours, cellLoc, colWidths, rowLabels, rowColours, rowLoc, colLabels,
                     colColours, colLoc, loc, bbox, edges, **kwargs)

    def add_table(self, tab):
        """Add a matplotlib.table.Table (drawn in axes coordinates, not clipped).  Returns it."""
        from matplotlib.table import _TablePrim
        if tab._axes is not None and tab._axes is not self:
            raise ValueError("Can not reset the Axes. You are probably trying to reuse an artist in more than one "
                             "Axes which is not supported")
        tab._axes = self
        self._add(_TablePrim(tab))
        return tab

    def _patches(self):
        out = []
        for q in self._prims:
            d = q.__dict__
            if "_bar_artists" in d:
                out += [r for r in d["_bar_artists"] if r is not None]
            elif isinstance(q, Rects) or q.options.get("wedge"):
                raise NotImplementedError("Axes.patches of pie wedges or of bars drawn by seaborn is not in Sagebrush yet")
            elif "_patch" in d:
                out.append(d["_patch"])
        return out

    def _hold_container(self, c, prim):
        """a container added to Axes.containers (matplotlib's add_container), prim what draws it, if anything does"""
        held = self.__dict__.setdefault("_containers", [])
        if not c._label:
            c._label = "_container%d" % len(held)
        held.append(c)
        if prim is not None:
            c._prim, prim._container = prim, c
        c._remove_method = self._drop_container

    def _drop_container(self, c):
        self._containers.remove(c)
        prim = c.__dict__.get("_prim")
        if prim is not None:
            prim.__dict__.pop("_container", None)

    def _tables(self):
        return [p.table for p in self._prims if p.kind == "table"]

    @property
    def patches(self):
        """The patches added (add_patch, arrow, fill), as matplotlib's ArtistList: a view, kept up to date."""
        self._patches()
        return _ArtistList(self, "patches")

    @property
    def containers(self):
        """The containers of bar, barh, hist and errorbar, in order, as matplotlib's list."""
        if any(p.options.get("legend_role") == "container" and "_container" not in p.__dict__
               and "_bar_artists" not in p.__dict__ for p in self._prims):
            raise NotImplementedError("Axes.containers of a stem plot or of seaborn's bars is not in Sagebrush yet")
        return self.__dict__.setdefault("_containers", [])

    @property
    def tables(self):
        """The tables added (Axes.table), as matplotlib's ArtistList: a view, kept up to date."""
        return _ArtistList(self, "tables")

    @property
    def transData(self):
        """Data to display coordinates (matplotlib.transforms.CompositeGenericTransform: linear axes)."""
        t = self.__dict__.get("_trans_data")
        if t is None:
            from matplotlib.transforms import CompositeGenericTransform
            t = self.__dict__["_trans_data"] = CompositeGenericTransform(self)
        return t

    def _autoscale_on(self, a):
        fixed = bool(self._opts.get("_" + a + "fixed"))
        # (an Axes sharing the axis keeps its own flag when the limits were set with emit=False, as matplotlib's)
        kept = self._opts.get("_" + a + "auto_kept")
        return kept[0] if kept is not None and kept[1] == fixed else not fixed

    def get_autoscalex_on(self):
        """Whether the x axis autoscales (set_xlim and autoscale(False) stop it)."""
        return self._autoscale_on("x")

    def get_autoscaley_on(self):
        """Whether the y axis autoscales (set_ylim and autoscale(False) stop it)."""
        return self._autoscale_on("y")

    def get_autoscale_on(self):
        return all(getattr(self, "get_autoscale%s_on" % a)() for a in self._axis_names)

    def fill(self, *args, data=None, **kw):
        """Filled polygons: fill(x, y), fill(x, y, 'r'), fill(x1, y1, x2, y2, ...);
        each in the next color of the patch cycle unless given (color=, or a
        format string's color letter). Returns the list of Polygon patches.

        EXAMPLES::

            sage: import matplotlib.pyplot as plt
            sage: fig, ax = plt.subplots()
            sage: [str(p) for p in ax.fill([0, 1, 1, 0], [0, 0, 1, 1], alpha=0.5)]
            ['Polygon5((0, 0) ...)']
        """
        from matplotlib.patches import Polygon as _PatchPolygon
        args = list(args)
        out = []
        while args:
            if len(args) < 2:
                raise ValueError("fill needs x and y")
            x, y = _list(args.pop(0)), _list(args.pop(0))
            fmt = args.pop(0) if args and isinstance(args[0], str) else None
            named = _parse_fmt(fmt)[0]  # (read, and refused, with a color= too, as matplotlib's)
            col = kw.get("color", kw.get("facecolor", kw.get("fc")))
            if col is None:
                col = named
            col = self._color(col, True)
            o = {k: v for k, v in kw.items() if k not in ("color", "facecolor", "fc")}
            p = _PatchPolygon(list(zip(x, y)), facecolor=col, **o)
            out.append(self.add_patch(p))
        return out

    def errorbar(self, x, y, yerr=None, xerr=None, fmt="", *args, ecolor=_EB_NONE, elinewidth=_EB_NONE,
                 capsize=_EB_NONE, barsabove=_EB_FALSE, lolims=_EB_FALSE, uplims=_EB_FALSE, xlolims=_EB_FALSE,
                 xuplims=_EB_FALSE, errorevery=_EB_ONE, capthick=_EB_NONE, elinestyle=_EB_NONE, **kw):
        """Error bars as matplotlib's: each of yerr and xerr a scalar, N values (both
        ways) or a (2, N) array of the lower and upper errors, broadcast as NumPy does; fmt '' draws the data
        as a line, 'o' (a marker alone) as markers, 'none' (any case) not at all; caps only with
        capsize > 0 (rcParams['errorbar.capsize'], 0 by default); lolims, uplims, xlolims and xuplims make a bar
        one-sided, a caret at its end; errorevery N, (start, N), a slice or a mask draws the bars of those points
        only. The bars' ends are the data plus or minus the errors in the values' own arithmetic (Python integers
        exactly). Returns an ErrorbarContainer (data line, caplines, barlinecols), the x bars before the y bars, as
        matplotlib's.

        EXAMPLES::

            sage: import matplotlib.pyplot as plt
            sage: fig, ax = plt.subplots()
            sage: c = ax.errorbar([0, 1], [1, 2], yerr=[[0.5, 1], [1, 2]])
            sage: [s.tolist() for s in c[2][0].get_segments()]
            [[[0.0, 0.5], [0.0, 2.0]], [[1.0, 1.0], [1.0, 4.0]]]
        """
        import datetime as _dt
        import numpy as np
        # (matplotlib 3.11.1's signature: the parameters after fmt in this order, keyword-only in 3.12, positional
        # still taken with its deprecation warning naming the first, before a count or a repeat is refused; color
        # and label are keywords only. The defaults are markers, so that a keyword given as well is seen even when
        # its value is the default)
        who = "errorbar()" if kw.pop("_eb_pyplot", False) else "Axes.errorbar()"
        names = ("ecolor", "elinewidth", "capsize", "barsabove", "lolims", "uplims", "xlolims", "xuplims",
                 "errorevery", "capthick", "elinestyle")
        given = dict(ecolor=ecolor, elinewidth=elinewidth, capsize=capsize, barsabove=barsabove, lolims=lolims,
                     uplims=uplims, xlolims=xlolims, xuplims=xuplims, errorevery=errorevery, capthick=capthick,
                     elinestyle=elinestyle)
        if args:
            import warnings
            from matplotlib import MatplotlibDeprecationWarning
            warnings.warn("Passing the %s parameter of errorbar() positionally is deprecated since Matplotlib 3.10; "
                          "the parameter will become keyword-only in 3.12." % names[0], MatplotlibDeprecationWarning,
                          stacklevel=3 if who == "errorbar()" else 2)
            if len(args) > len(names):
                lead = 3 if who == "Axes.errorbar()" else 2
                raise TypeError("%s takes from %d to %d positional arguments but %d were given"
                                % (who, lead, lead + 3 + len(names), lead + 3 + len(args)))
            for name, v in zip(names, args):
                if not isinstance(given[name], _EbDefault):
                    raise TypeError("%s got multiple values for argument '%s'" % (who, name))
                given[name] = v
        (ecolor, elinewidth, capsize, barsabove, lolims, uplims, xlolims, xuplims, errorevery, capthick,
         elinestyle) = (given[k].value if isinstance(given[k], _EbDefault) else given[k] for k in names)
        color, label = kw.pop("color", None), kw.pop("label", None)
        # (the arithmetic of matplotlib 3.11.1's Axes.errorbar, ported (matplotlib License, NOTICE.md): x, y and the
        # errors as given (a list's items as Python numbers), the bars' ends dep - err and dep + err, a limit's side
        # at the data, each direction's bars and caps in matplotlib's order)
        xobj, xv = _eb_values(x)
        yobj, yv = _eb_values(y)
        if len(xv) != len(yv):
            raise ValueError("'x' and 'y' must have the same size")
        # (matplotlib's plot checks the dimensions, made even with fmt 'none', before the errors are read)
        sx, sy = _plot_shape(x), _plot_shape(y)
        if len(sx) > 2 or len(sy) > 2:
            raise ValueError("x and y can be no greater than 2D, but have shapes %s and %s" % (sx, sy))
        n = len(xv)
        every = _errorevery_mask(n, errorevery)
        xs, ys = [_elem_float(v) for v in xv], [_elem_float(v) for v in yv]
        none = isinstance(fmt, str) and fmt.lower() == "none"
        fcolor, marker, ls = _parse_fmt(fmt) if not none else (None, None, None)
        # (error bars alone, fmt "none", take no color from the cycle: "C0" when none is given)
        col = self._color(color or fcolor) if not none or color else to_color("C0")
        ecol = to_color(ecolor) if ecolor is not None else col
        # (the data line made first and kept even when an error is refused, as matplotlib adds it before it checks
        # the errors; drawn above the bars, as its zorder puts it)
        data_prim = None
        # (the bars' width: elinewidth, else the line width given (linewidth/lw), as matplotlib's errorbar passes it
        # to them; a keyword given as None not given)
        lw_kw = next((kw[k] for k in ("linewidth", "lw") if kw.get(k) is not None), None)
        if not none:
            # (the data line's own style keywords, as matplotlib's errorbar passes them to it: line style, width,
            # marker, marker size and alpha, over fmt's; the style as given kept for Line2D's getters)
            # (a keyword given as None is not given, fmt's style kept, as matplotlib's normalize_kwargs drops it)
            given = lambda *names: next((kw[k] for k in names if kw.get(k) is not None), None)
            ls = given("linestyle", "ls") if given("linestyle", "ls") is not None else ls
            marker = given("marker") if given("marker") is not None else marker
            lw, ms, alpha = given("linewidth", "lw"), given("markersize", "ms"), given("alpha")
            if ls is None:
                ls = "-"
            no_line = ls in ("None", "none", " ", "")
            has_marker = marker not in (None, "", " ", "none", "None")
            dcol, extra = col, {}
            if alpha is not None:
                dcol, extra = _opaque(col), {"alpha": alpha}
            if not no_line:
                if ls not in ("-", "solid"):
                    extra["linestyle"] = ls
                data_prim = Line(xs, ys, color=dcol, thickness=(float(lw) if lw is not None else 1.5) * PT,
                                 marker=marker if has_marker else None,
                                 markersize=float(ms) * PT / 2 if ms is not None else 3, **extra)
            else:
                # (no line and no marker: the data line drawn as nothing, only the bars, as matplotlib's)
                data_prim = Points(xs, ys, color=dcol, marker=marker if has_marker else "o",
                                   size=float(ms) * PT / 2 if ms is not None else 3.5, hidden=not has_marker, **extra)
            lname = {"solid": "-", "dashed": "--", "dashdot": "-.", "dotted": ":"}
            # (its label matplotlib's '_nolegend_': the legend entry is the container's; one set since is the line's)
            data_prim.options.update(label=None, label_given="_nolegend_")
            data_prim._z_line = 1.9 if barsabove else 2.1  # (just over or under the bars, as matplotlib's)
            _zed(data_prim, kw, -0.1 if barsabove else 0.1)
            # (no color given: the cycle's, as an RGB tuple, as matplotlib's errorbar takes it from get_next_color)
            from matplotlib.colors import to_rgb as _to_rgb
            data_prim._style_spec = {"color": color if color is not None else (fcolor if fcolor is not None else _to_rgb(col)),
                                     "linestyle": "None" if no_line else lname.get(ls, ls),
                                     "marker": marker if has_marker else "None",
                                     "linewidth": float(lw) if lw is not None else float(rcParams["lines.linewidth"]),
                                     "markersize": float(ms) if ms is not None else float(rcParams["lines.markersize"])}
        # (barsabove: the bars and caps drawn over the data line, as matplotlib's zorder below them puts it)
        data = None
        if barsabove and data_prim is not None:
            data, data_prim = Line2D(self._add(data_prim)), None
        try:
            self._eb_given, self._eb_z = (x, y), {"zorder": kw.get("zorder")}
            caps, barlines = self._errorbar_bars(xv, yv, xobj, yobj, xerr, yerr, lolims, uplims, xlolims, xuplims,
                                                 every, ecol, elinewidth if elinewidth is not None else lw_kw, capsize)
        finally:
            if data_prim is not None:
                data = Line2D(self._add(data_prim))
        # (the legend's entry is the ErrorbarContainer's, after the other artists)
        # (the data line a child of the Axes too, its own label shown once one is set, as matplotlib's; the container's
        # label kept apart from it)
        handle = data or (barlines[0] if barlines else None)
        if handle is not None:
            handle._prim.options.update(legend_role="both" if data is not None else "container",
                                        container_label=None if label is None or str(label).startswith("_") else str(label),
                                        container_label_given=None if label is None else str(label))
            # (its legend handle: the first of the artists matplotlib's HandlerErrorbar draws, a LineCollection of
            # the bars when there are any, else the data line, a Line2D)
            handle._prim._eb_has_bars = bool(barlines)
            # (the bars' color and width and their directions, for the legend's swatch when no line or marker is
            # drawn: the bars alone, as matplotlib's HandlerErrorbar draws them)
            if barlines:
                bo = barlines[0]._prim.options
                # (the bars' color as given (ecolor, else the line's), not its CSS form: an RGBA tuple kept exactly, as
                # matplotlib's get_color reads it back)
                bar_spec = ecolor if ecolor is not None else (color if color is not None else
                                                              (fcolor if fcolor is not None else col))
                # (the bars' width in points as given: elinewidth, else lw/linewidth, else the rcParams default)
                bar_lw = elinewidth if elinewidth is not None else lw_kw if lw_kw is not None else rcParams["lines.linewidth"]
                handle._prim._eb_bar_lw = bar_lw
                handle._prim._eb_bar_swatch = (_rgba_kept(bar_spec), bar_lw, xerr is not None, yerr is not None)
                # (errorbar's alpha, the bars' too, as matplotlib's: its handle's)
                handle._prim._eb_bar_alpha = kw.get("alpha")
                # (no data line (fmt='none'): the legend draws the bars only)
                handle._prim._eb_no_data = data is None
        made = ErrorbarContainer((data, tuple(caps), tuple(barlines)), has_xerr=xerr is not None,
                                 has_yerr=yerr is not None)
        made._label = None if label is None else str(label)
        self._hold_container(made, None if handle is None else handle._prim)
        return made

    def _errorbar_bars(self, xv, yv, xobj, yobj, xerr, yerr, lolims, uplims, xlolims, xuplims, every, ecol,
                       elinewidth, capsize):
        from matplotlib._errorbar import _errorbar_bars
        return _errorbar_bars(self, xv, yv, xobj, yobj, xerr, yerr, lolims, uplims, xlolims, xuplims, every, ecol,
                              elinewidth, capsize)

    def step(self, x, y, *args, where="pre", **kw):
        # (the arguments read as plot reads them, every group checked before any line is drawn, as matplotlib's step
        # passes them all to plot; more groups each stepped, an x not given the indices)
        if "color" in kw and "c" in kw:
            raise TypeError("Got both 'color' and 'c', which are aliases of one another")
        # (step's x and y are always data, a string y too; its format and any more groups follow)
        has_fmt = bool(args) and isinstance(args[0], str)
        fmt0 = args[0] if has_fmt else None
        # (an empty format string is still the format, not data, as matplotlib reads it)
        more, more_none = _plot_groups(args[1 if has_fmt else 0:])
        groups = [(_rows(x), _rows(y), fmt0)] + more
        none_x = ({0} if x is None else set()) | {k + 1 for k in more_none}
        self._check_plot_groups(groups, none_x, kw)
        # (a markevery fraction, not supported, refused before any line is added; other refusals when drawn, as
        # matplotlib's)
        try:
            _markevery_indices(0, kw.get("markevery"))
        except ValueError:
            pass
        if len(groups) > 1:
            out = []
            for gx, gy, gfmt in groups:
                # (an x not given: the indices of y's rows, one for a single value)
                gx = list(builtin_range(_plot_shape(gy)[0])) if gx is None else gx
                out += self.step(gx, gy, *([] if gfmt is None else [gfmt]), where=where, **kw)
            return out
        x, y, fmt = groups[0]
        fmt = () if fmt is None else (fmt,)
        xs, ys = _list(x), _list(y)
        # (the values as given, read back exactly (2**53 + 1, Decimals, Fractions), as matplotlib keeps them)
        rx, ry = _given_rows(x), _given_rows(y)
        sx, sy = _step_expand(xs, ys, where)
        # (the lines read back the data as given, as matplotlib's, whose drawstyle draws the steps; a 2-D x or y one
        # line per column, each its own column. plot is given a rectangular 2-D x's vertices as floats (a value
        # that isn't one, a date, None), each line then drawn through its columns' steps; an x or y with no rows as
        # it is, its columns kept)
        cols, xcols = len(_plot_shape(y)) > 1, len(_plot_shape(x)) > 1

        def number(v):
            f = _step_vertex(v)
            return f if f is None or isinstance(f, float) else None

        if not xs:
            px = x
        elif xcols:
            px = [[number(v) for v in r] for r in sx]
        else:
            px = sx
        lines = self.plot(px, sy if ys else y, *fmt, **kw)
        for j, l in enumerate(lines):
            p = l._prim
            p._step_where = where
            # (a one-column array broadcast against the other's columns; its values floats where all of the array's
            # are numbers, as NumPy makes it a float array, else as given (dates, Decimals: an object array))
            p._xgiven = _column(rx, j) if xcols else list(rx)
            p._ygiven = _column(ry, j) if cols else list(ry)
            # (markevery: the markers at those data points only, as matplotlib's)
            p._markevery = kw.get("markevery")
            if xcols or cols:
                # (each line drawn through its own columns' steps)
                l._restep()
            # (its markers at the data points, not the steps' corners, as matplotlib's drawstyle draws only the line)
            p.marker_xs, p.marker_ys = _markevery_pick(p, [number(v) for v in _flat(p._xgiven)], [number(v) for v in _flat(p._ygiven)])
        return lines

    def stem(self, x, y=None, *args, **kw):
        if len(args) > 1:
            raise TypeError("stem() takes 1-3 positional arguments but %d were given" % (2 + len(args)))
        if isinstance(y, str):
            args, y = (y,), None
        linefmt = kw.get("linefmt")
        if linefmt is None:
            linefmt = args[0] if args else "C0-"
        if y is None:
            x, y = list(builtin_range(len(_list(x)))), x
        xs, ys = _list(x), _list(y)
        orientation = kw.get("orientation", "vertical")
        if orientation not in ("horizontal", "vertical"):
            raise ValueError("%r is not a valid value for orientation. Supported values are 'horizontal', 'vertical'" % orientation)
        horizontal = orientation == "horizontal"
        line_color, _, style = _stem_format(linefmt)
        color = kw.get("color") or line_color
        fmt = kw.get("markerfmt")
        mc, marker, ms = _stem_format("o" if fmt is None else " " if fmt == "" else fmt)
        base = kw.get("basefmt")
        bc, bm, bs = _stem_format("C3-" if base is None else base)
        bottom = kw.get("bottom", 0)
        draw = self.hlines if horizontal else self.vlines
        stems = draw(xs, bottom, ys, colors=color, linestyles=style or rcParams["lines.linestyle"], label="_nolegend_")
        ends, level = [min(xs), max(xs)], [bottom, bottom]
        if horizontal:
            xs, ys, ends, level = ys, xs, level, ends
        markers, = self.plot(xs, ys, marker=marker or "o", color=mc or color, linestyle=ms or "None", label="_nolegend_")
        baseline, = self.plot(ends, level, color=bc, marker=bm, linestyle=bs or rcParams["lines.linestyle"], label="_nolegend_")
        label = kw.get("label")
        if not label:
            label = "_container%d" % len(self.__dict__.get("_containers", ()))
        container = _StemContainer(markers, stems, baseline)
        container.set_label(label)
        return container

    def axhline(self, y=0, xmin=0, xmax=1, **kw):
        """A horizontal line at y from xmin to xmax (fractions of the axes' width)."""
        return self._axline(y, False, xmin, xmax, kw)

    def axvline(self, x=0, ymin=0, ymax=1, **kw):
        """A vertical line at x from ymin to ymax (fractions of the axes' height)."""
        return self._axline(x, True, ymin, ymax, kw)

    def _axline(self, v, vertical, lo, hi, kw):
        o = _line_props(kw)
        # (matplotlib's: rcParams lines.color C0 and lines.linewidth, not the
        # color cycle)
        # (an alpha given replaces the color's own, which set_alpha(None)
        # brings back, as a plot line's)
        given = o["color"] or "#1f77b4"
        p = AxLine(float(v), vertical, (float(lo), float(hi)), color=given if o["alpha"] is None else _opaque(given),
                   color_given=given, linestyle=o["linestyle"], thickness=o["linewidth"] * PT, alpha=o["alpha"], label=o["label"],
                   label_given=o["label_given"],
                   hidden=not o["visible"])
        # (matplotlib autoscales the line's axis only for a value outside its current bounds; inside them the view
        # stays until other data autoscales it, the line's value counted then)
        a = "x" if vertical else "y"
        view = self._xlim() if vertical else self._ylim()
        inside = min(view) <= float(v) <= max(view)
        # (each sharing Axes' own view, before the line is added: one set with emit=False stays its own)
        before = {id(ax): (ax._xlim() if vertical else ax._ylim()) for ax in self._group(a)}
        # (outside, an infinite value too: autoscaling asked for, even without a finite value; NaN asks nothing)
        p.options["autoscale_request"] = not inside and not math.isnan(float(v))
        art = _AxLine2D(self._add(_zed(p, kw), vertical, not vertical))
        for ax in self._group(a):
            if ax._opts.get("_" + a + "fixed") or ax._opts.get(a + "min") is not None or ax._opts.get(a + "max") is not None:
                continue
            if inside:
                own = before[id(ax)]
                ax._opts["_" + a + "view"] = (min(own), max(own))
            elif p.options["autoscale_request"] and p.bbox() is None:
                ax._drop_unheld_view(a)
        return art

    def hlines(self, y, xmin, xmax, colors=None, linestyles="solid", *, label="", data=None, **kwargs):
        """Lines at each y from xmin to xmax: a LineCollection."""
        return self._lines("hlines", y, xmin, xmax, colors, linestyles, label, data, kwargs)

    def vlines(self, x, ymin, ymax, colors=None, linestyles="solid", *, label="", data=None, **kwargs):
        """Lines at each x from ymin to ymax: a LineCollection."""
        return self._lines("vlines", x, ymin, ymax, colors, linestyles, label, data, kwargs)

    def _lines(self, name, v, lo, hi, colors, linestyles, label, data, kw):
        if data is not None:
            raise NotImplementedError("%s(): data= is not supported by sagebrush's matplotlib" % name)
        # (as matplotlib's: the positions and ends raveled, each end broadcast to the positions' count; then the
        # collection's colors and styles, then its keywords, in turn (an unknown one its AttributeError), before it
        # is added)
        vs = _flat_floats(v)
        n = len(vs)

        def spread(a):
            a = _flat_floats(a)
            if len(a) not in (1, n):
                raise ValueError("could not broadcast input array from shape (%d,) into shape (%d,)" % (len(a), n))
            return a * n if len(a) == 1 else a
        prims = []
        for p, a, b in zip(vs, spread(lo), spread(hi)):
            xs, ys = ([p, p], [a, b]) if name == "vlines" else ([a, b], [p, p])
            prims.append(Line(*((xs, ys) if all(map(math.isfinite, (p, a, b))) else ([], [])), legend_role="none"))
        # (the data limits the collection adds are two corners, as matplotlib's hlines and vlines add them: the
        # smallest and largest finite x and y of all its ends (a NaN end leaves the other's), carried by the first
        # line, the others adding none; on a log axis its smallest positive value is a corner's)
        # (which vertices count, as matplotlib's _combine_masks and masked vertices give them: an end given per
        # position, with a value not finite there, masks its whole segment, which adds nothing; an end given once
        # for several positions, NaN, masks only that vertex, its segment's other vertex still counted)
        per_lo, per_hi = len(_flat_floats(lo)) == n, len(_flat_floats(hi)) == n
        ex, ey = [], []
        for p, a, b in zip(vs, spread(lo), spread(hi)):
            if not math.isfinite(p) or (per_lo and not math.isfinite(a)) or (per_hi and not math.isfinite(b)):
                continue
            for q in (a, b):
                if math.isnan(q):
                    continue
                (ex if name == "hlines" else ey).append(q)
                (ey if name == "hlines" else ex).append(p)
        ex = [q for q in ex if math.isfinite(q)]
        ey = [q for q in ey if math.isfinite(q)]
        corners = (min(ex), max(ex), min(ey), max(ey)) if ex and ey else None
        for k, t in enumerate(prims):
            t.options["data_box"] = corners if (k == 0 and corners is not None) else "none"
            t._plotted_xs, t._plotted_ys = ([corners[0], corners[1]], [corners[2], corners[3]]) if (k == 0 and corners) else ([], [])
        # (an empty collection is an artist too: an undrawn line, out of the limits, carries its legend entry)
        prims = prims or [Line([], [], nodata=True)]
        prims[0].options["legend_role"] = "child"
        # (its legend handle's style reads back '--' whatever the collection's, solid too, as matplotlib's
        # LineCollection handler gives its line the collection's dashes)
        prims[0]._handle_linestyle = "--"
        lc = _LineCollection(prims, n, None)
        lc.set_linestyle(linestyles)
        if colors is not None:
            lc.set_color(colors)
        lc.set_label(("" if label is None else str(label)) or self._child())
        for k, val in kw.items():
            f = getattr(lc, "set_" + k, None)
            if f is not None:
                f(val)
            elif k not in _LC_PROPS:
                raise AttributeError("LineCollection.set() got an unexpected keyword argument '%s'" % k)
            elif k not in _LC_INERT:
                raise NotImplementedError("%s(): %s not supported by sagebrush's matplotlib" % (name, k))
        for p in prims[:n]:
            self._add(p)
        self._prims += prims[n:]
        self._lcx += len(prims) - 1
        return lc

    def text(self, x, y, s, fontdict=None, **kw):
        # (fontdict: text properties the keywords override, as matplotlib's; a number there, where Sagebrush had the font
        # size, is that)
        if fontdict is not None:
            kw = {**(fontdict if isinstance(fontdict, dict) else {"fontsize": fontdict}), **kw}
        from matplotlib.text import _both_weights, _FONT_KEYS, _font_props
        for names in (("fontsize", "size"), ("color", "c"), ("ha", "horizontalalignment"), ("va", "verticalalignment")):
            _both_weights(kw, names)
        fp = [kw[k] for k in kw if k in _FONT_KEYS]
        size = kw.get("fontsize", kw.get("size", _font_props(fp[-1], "size") if fp else None))
        size = _text_font_size(size)
        color, rotation, transform = kw.get("color", kw.get("c")), kw.get("rotation"), kw.get("transform")
        # (ax.transAxes: axes fractions, wherever the limits are when it is
        # drawn; as matplotlib's ax.text, not clipped unless clip_on=True)
        coords = "axes fraction" if transform is not None and getattr(transform, "_axes_fraction", False) else None
        if transform is not None and getattr(transform, "_ax", self) is not self or type(transform).__name__ == "IdentityTransform":
            raise NotImplementedError("text(transform=): only this Axes' own transData and transAxes are supported by "
                                      "sagebrush's matplotlib")
        # (the short name wins where both are given, as matplotlib's Text sets it last)
        color = kw["c"] if kw.get("c") is not None else color
        if color is None:
            color = rcParams._given("text.color")  # (None: the page's text color)
        box = later = None
        if kw.get("bbox") is not None:
            from matplotlib._annotations import text_box, _Later
            try:
                box = text_box(kw["bbox"], size)
            except _Later as e:  # (matplotlib's error when it is drawn)
                later = e.args
        weight = _text_weight(kw)
        rot = _text_rotation(0 if rotation is None else rotation)
        ma, ma_error = _text_multialignment(kw)
        return _TextArtist(_text_draw_errors(self._add(Text("" if s is None else s, x, y, fontsize=size * PT, color=to_color(color),
                       horizontal_alignment=next((kw[k] for k in ("horizontalalignment", "ha") if kw.get(k) is not None), "left"),
                       vertical_alignment=next((kw[k] for k in ("verticalalignment", "va") if kw.get(k) is not None), "baseline"),
                       rotation=rot, no_bbox=True,
                       multialignment=ma,
                       rotation_mode=kw.get("rotation_mode") or "default",
                       coords=coords, clip=bool(kw.get("clip_on", False)), box=box, later=later, **_text_look(kw),
                       zorder=None if kw.get("zorder") is None else float(kw["zorder"]), weight=_weight_opt(weight),
                       no_layout=not kw.get("in_layout", True))), rot, ma_error), "text.Text")._weighted(weight)

    @property
    def transAxes(self):
        t = _AxesFraction()
        t._ax = self  # (whose fractions they are)
        return t

    def annotate(self, text, xy, xytext=None, xycoords="data", textcoords=None, arrowprops=None, annotation_clip=None, **kw):
        # (its coordinates, box and arrow: matplotlib._annotations)
        from matplotlib._annotations import annotation
        if "size" in kw and "fontsize" in kw:
            raise TypeError("Got both %r and %r, which are aliases of one another" % tuple(k for k in kw if k in ("size", "fontsize")))
        size_pt = _text_font_size(kw.get("size", kw.get("fontsize")))
        weight = _text_weight(kw)
        rot = _text_rotation(kw.get("rotation", 0))
        ma, ma_error = _text_multialignment(kw)
        return _Annotation(_text_draw_errors(self._add(annotation(
            "" if text is None else text, xy, xytext, xycoords, textcoords, arrowprops, annotation_clip, kw, size_pt,
            fontsize=size_pt * PT, color=to_color(kw.get("color", kw.get("c", rcParams._given("text.color")))), rotation=rot,
            horizontal_alignment=kw.get("horizontalalignment", kw.get("ha", "left")),
            vertical_alignment=kw.get("verticalalignment", kw.get("va", "baseline")),
            multialignment=ma, weight=_weight_opt(weight),
            rotation_mode=kw.get("rotation_mode") or "default", **_text_look(kw))), rot, ma_error), "text.Text")._weighted(weight)

    def pie(self, x, explode=None, labels=None, colors=None, autopct=None, pctdistance=0.6, shadow=False,
            labeldistance=1.1, startangle=0, radius=1, counterclock=True, wedgeprops=None, textprops=None,
            center=(0, 0), frame=False, rotatelabels=False, *, normalize=True, hatch=None, data=None):
        """A pie of the wedge sizes x, as matplotlib 3.11 draws it: each wedge's fraction of their sum (normalize),
        or the sizes themselves (normalize=False, their sum at most 1: a partial pie), laid from startangle
        counterclockwise (or clockwise), a wedge moved out by its explode along its middle, its label at
        labeldistance and its autopct text at pctdistance (in radii) from its own center; a PieContainer back.
        wedgeprops are properties of the wedges (width= a donut's), textprops of the texts; data, what x, explode,
        labels and colors are looked up in by name."""
        import numpy as np
        if data is not None:
            def named(v):
                # (matplotlib's _replacer: a name data has, else the value itself)
                try:
                    return data[v] if isinstance(v, str) else v
                except Exception:
                    return v
            x, explode, labels, colors = named(x), named(explode), named(labels), named(colors)
        # (as matplotlib 3.11's, its arithmetic in the array's own type: float32 sizes summed and divided as float32,
        # integers kept; checked for sign, finiteness and a zero sum, normalized or not)
        big = None
        try:
            X = np.asarray(x)
        except NotImplementedError:
            # (integers past 2**53, which this numpy can't hold in int64: kept as Python's (an object array), their
            # fractions as NumPy's int64 x / x.sum(): each and the exact sum as floats, divided)
            big = [int(v) for v in (x.tolist() if hasattr(x, "tolist") else x)]
            X = np.array([float(v) for v in big])
        if X.dtype.kind not in "biuf":
            X = np.asarray(_list(x) if not hasattr(x, "shape") else x, dtype=float)
        if X.ndim > 1:
            raise ValueError("x must be 1D")
        if np.any(X < 0):
            raise ValueError("Wedge sizes 'x' must be non negative values")
        if not np.all(np.isfinite(X)):
            raise ValueError("Wedge sizes must be finite numbers")
        sx = X.sum() if big is None else sum(big)
        if sx == 0:
            raise ValueError("All wedge sizes are zero")
        if normalize:
            with np.errstate(all="ignore"):
                fracs = X / sx if big is None else np.array([float(v) / float(sx) for v in big])
        elif sx > 1:
            raise ValueError("Cannot plot an unnormalized pie with sum(x) > 1")
        else:
            fracs = X
        n = len(X)
        labels = list(labels) if labels is not None else [""] * n
        explode = list(explode) if explode is not None else [0] * n
        if len(labels) != n:
            raise ValueError("'labels' must be of length 'x', not %d" % len(labels))
        if len(explode) != n:
            raise ValueError("'explode' must be of length 'x', not %d" % len(explode))
        import numbers
        for name, v in (("radius", radius), ("startangle", startangle)):
            if not isinstance(v, numbers.Real):
                raise TypeError("%r must be an instance of numbers.Real, not a %s" % (name, type(v).__name__))
        if radius <= 0:
            raise ValueError("'radius' must be a positive number, not %s" % (radius,))
        x_c, y_c = float(center[0]), float(center[1])
        if colors is not None:
            import itertools
            colors = itertools.cycle(colors)
        wedges, label_texts, pct_texts = [], [], []
        radius = float(radius)
        # (in turns, as matplotlib's: theta1 = startangle / 360, each wedge from theta1 to theta1 +- its fraction, in
        # the fractions' own type)
        theta1 = startangle / 360
        for i, (frac, label, expl) in enumerate(zip(fracs, labels, explode)):
            theta2 = (theta1 + frac) if counterclock else (theta1 - frac)
            thetam = 2 * np.pi * 0.5 * (theta1 + theta2)
            cx, cy = x_c + float(expl) * math.cos(thetam), y_c + float(expl) * math.sin(thetam)
            d1, d2 = float(360. * min(theta1, theta2)), float(360. * max(theta1, theta2))
            w = _pie_wedge_class()((cx, cy), radius, d1, d2, label=label,
                                   facecolor=self._color(None, True) if colors is None else next(colors), clip_on=False)
            w._set_props(wedgeprops or {}, "Wedge", what="pie(wedgeprops=...)")
            w._prim = self._add(_patch_prim(w, w._face_default))
            w._prim._patch, w.axes = w, self
            w.set_label(w._label)
            if shadow:
                # (behind it, matplotlib.patches.Shadow)
                from matplotlib.patches import Shadow
                s = Shadow(w, **{"ox": -0.02, "oy": -0.02, "label": "_nolegend_", **(shadow if isinstance(shadow, dict) else {})})
                s._prim = self._add(_patch_prim(s, None))
                s._prim._patch, s.axes = s, self
                s._prim.options["wedge"] = True
            thetam = 2 * math.pi * 0.5 * (w.theta1 + w.theta2) / 360  # (where the texts go, from the wedge's angles, as pie_label)
            wedges.append(w)
            (cx, cy), r = w.center, w.r
            if labeldistance is not None:
                xt = cx + labeldistance * r * math.cos(thetam)
                yt = cy + labeldistance * r * math.sin(thetam)
                props = {"fontsize": rcParams["xtick.labelsize"], "horizontalalignment": "left" if xt > 0 else "right"}
                if rotatelabels:
                    # (read outwards from the pie, as matplotlib's)
                    props.update(verticalalignment="bottom" if yt > 0 else "top", rotation=math.degrees(thetam) + (0 if xt > 0 else 180))
                label_texts.append(self._pie_text(xt, yt, label, props, textprops))
            if autopct is not None:
                if isinstance(autopct, str):
                    # (a format string with no conversion is its own text, as matplotlib shows it)
                    txt = autopct % (100. * frac) if "%" in autopct else autopct
                elif callable(autopct):
                    txt = autopct(100. * frac)
                else:
                    raise TypeError("autopct must be callable or a format string")
                pct_texts.append(self._pie_text(cx + pctdistance * r * math.cos(thetam),
                                                cy + pctdistance * r * math.sin(thetam), txt, {"horizontalalignment": "center"}, textprops))
            theta1 = theta2
        if hatch is not None:
            _not_drawn("pie", "hatch")
        self._opts.update({"aspect_ratio": 1, "xinvert": False, "yinvert": False})
        if not frame:
            # (matplotlib's pie, frame=False: the frame off, the ticks emptied and the limits 1.25 either side of the
            # center; ticks set afterwards are drawn, frameless, _pie_ticks; an axis('off') before stays, as
            # matplotlib's. frame=True: the ticks and the frame kept, the limits autoscaled to the wedges)
            self._set_ticks("x", [], None, {})
            self._set_ticks("y", [], None, {})
            self._opts.update({"axes": False, "_frame_off": True})
            self._frameon = False
            # (the limits set as matplotlib's set(xlim=, ylim=): autoscaling stopped, and the Axes sharing an axis
            # given them too)
            self._set_lim("x", -1.25 + x_c, 1.25 + x_c)
            self._set_lim("y", -1.25 + y_c, 1.25 + y_c)
        from matplotlib.container import PieContainer
        values = X
        if big is not None:
            values = np.empty(len(big), dtype=object)
            for k, v in enumerate(big):
                values[k] = v
        return PieContainer(wedges, label_texts, pct_texts, values, normalize, autopct is not None)

    def _pie_text(self, x, y, s, props, given):
        """a text of a pie at (x, y): props, over them the ones given (pie's textprops), as matplotlib.text.Text's"""
        from matplotlib.text import Text as Text_, _ALIASES, _both_weights, _font_props
        t = Text_(x, y, s, va="center", clip_on=False)
        given = given or {}
        names = {**_ALIASES, "weight": "fontweight", "font": "fontproperties", "font_properties": "fontproperties"}
        for k in given:
            _both_weights(given, (k, names.get(k, k)))
        # (one after the other, as matplotlib's Artist.set: font properties over a size set before them)
        for k, v in {**props, **{names.get(k, k): v for k, v in given.items()}}.items():
            if k == "fontproperties":
                t.set_fontsize(_font_props(v, "size"))
                t.set_fontweight(_font_props(v, "weight"))
            elif k in ("x", "y", "bbox", "clip_on"):
                setattr(t, "_" + k, v)
            elif k in ("horizontalalignment", "verticalalignment", "fontsize", "color", "fontweight", "rotation",
                       "alpha", "visible", "zorder", "text", "position", "transform"):
                getattr(t, "set_" + k)(v)
            elif k in _TEXT_PROPS:
                _not_drawn("pie(textprops=...)", k)
            else:
                raise AttributeError("Text.set() got an unexpected keyword argument %r" % (k,))
        return self.add_artist(t)

    def imshow(self, X, cmap=None, norm=None, aspect=None, interpolation=None, alpha=None, vmin=None, vmax=None,
               origin=None, extent=None, **kw):
        """An image, as matplotlib draws it: row 0 at the top (origin='upper', the
        y axis inverted) or at the bottom ('lower'); the axes' limits are the
        extent, (-0.5, ncols - 0.5, nrows - 0.5, -0.5) by default, and with
        aspect 'equal' (the default) the box shrinks to keep the cells square.
        Values map through the colormap's 256 colors between vmin and vmax (NaN
        is transparent); an (M, N, 3) or (M, N, 4) array is RGB(A), floats in
        [0, 1] or integers in [0, 255].  One PNG, its cells sharp unless an
        interpolation is asked for."""
        import numpy as np
        cmap = _cmap(cmap)
        A = np.asarray(X)
        if A.ndim not in (2, 3) or (A.ndim == 3 and A.shape[2] not in (3, 4)):
            raise TypeError("Invalid shape %s for image data" % (tuple(A.shape),))
        if A.ndim == 3 and A.size == 0:
            # (an empty RGB(A) image: matplotlib's reduction over no values, refused)
            raise ValueError("zero-size array to reduction operation minimum which has no identity")
        nr, nc = int(A.shape[0]), int(A.shape[1])
        # (transform: the data's (the default), or the Axes' fractions, ax.transAxes; another not supported)
        transform = kw.pop("transform", None)
        in_axes = isinstance(transform, _AxesFraction) and getattr(transform, "_ax", self) is self
        if transform is not None and not in_axes and transform is not self.__dict__.get("_trans_data"):
            raise NotImplementedError("imshow(transform=...): only ax.transData and ax.transAxes are supported by "
                                      "Sagebrush's matplotlib")
        # (origin and aspect not given: rcParams' image.origin and image.aspect, as matplotlib's; an image in the
        # Axes' fractions sets no aspect unless one is given)
        origin = origin or rcParams.get("image.origin", "upper")
        if aspect is None and not in_axes:
            aspect = rcParams.get("image.aspect", "equal")
        aspect = None if aspect is None else _image_aspect(aspect)
        given_extent = None if extent is None else list(extent)  # (a copy: a list changed later leaves it)
        if extent is None:
            extent = (-0.5, nc - 0.5, nr - 0.5, -0.5) if origin == "upper" else (-0.5, nc - 0.5, -0.5, nr - 0.5)
        import datetime as _dt
        if any(isinstance(v, (str, bytes, _dt.date)) for v in extent):
            # (strings are matplotlib's category units, dates its date units: neither is an axis Sagebrush has yet)
            raise NotImplementedError("an extent of strings or dates (matplotlib's category or date units) is not "
                                      "supported by Sagebrush's matplotlib yet")
        left, right, bottom, top = (float(v) for v in extent)
        lo = hi = None
        live = None  # (a norm object imshow draws through, for get_clim)
        if A.ndim == 3:
            # (a norm object with vmin or vmax as well: matplotlib's error, RGB(A) data too)
            if norm is not None and not isinstance(norm, str) and (vmin is not None or vmax is not None):
                raise ValueError("Passing a Normalize instance simultaneously with vmin/vmax is not supported.  "
                                 "Please pass vmin/vmax as arguments to the norm object when creating it")
            F = A.astype(float)
            if A.dtype.kind in "iu":
                F = F / 255.0
            px = np.zeros((nr, nc, 4), dtype=np.uint8)
            for ch in range(A.shape[2]):
                px[:, :, ch] = np.clip(np.round(F[:, :, ch] * 255), 0, 255).astype(np.uint8)
            if A.shape[2] == 3:
                px[:, :, 3] = 255
        else:
            F = A.astype(float)
            finite = F[np.isfinite(F)]
            # (a norm's vmin and vmax each; one it leaves None is set from the data,
            # on the norm itself, as matplotlib's autoscaling does)
            t = None
            if isinstance(norm, str) or (norm is not None and hasattr(norm, "autoscale_None")):
                # (a Normalize, LogNorm, TwoSlopeNorm or BoundaryNorm, or a scale's name (of vmin and vmax if given):
                # autoscaled from the finite values, then the pixels from norm(A), the values in their own float dtype
                # (float32 kept), as matplotlib's; a norm object with vmin or vmax too is its error; every value
                # masked, the bounds of a wholly masked array, 0; an empty image isn't drawn, nor its norm called)
                norm = _norm_for(norm, vmin, vmax)
                if A.dtype.kind in "iub":
                    norm.autoscale_None(A)
                elif finite.size or not F.size:
                    norm.autoscale_None(finite)
                else:
                    norm.autoscale_None(np.array([0.0]))
                t = np.atleast_1d(np.asarray(norm(A if A.dtype.kind == "f" else F))) if F.size else np.zeros(F.shape)
                lo, hi = norm.vmin, norm.vmax
                live = norm
            elif norm is not None:
                if getattr(norm, "vmin", None) is None and finite.size:
                    norm.vmin = float(finite.min())
                if getattr(norm, "vmax", None) is None and finite.size:
                    norm.vmax = float(finite.max())
                vmin = getattr(norm, "vmin", None) if vmin is None else vmin
                vmax = getattr(norm, "vmax", None) if vmax is None else vmax
            if t is None:
                # (no norm object: the shared colormapping of imshow and Sage's matrix_plot)
                lo = float(vmin) if vmin is not None else (float(finite.min()) if finite.size else 0.0)
                hi = float(vmax) if vmax is not None else (float(finite.max()) if finite.size else 1.0)
                if not F.size:
                    # (an empty image: its clim the bounds given, unset ones None, as matplotlib's; not drawn, so
                    # Normalize's refusal of vmin above vmax isn't raised)
                    lo = None if vmin is None else float(vmin)
                    hi = None if vmax is None else float(vmax)
                    px = np.zeros(F.shape + (4,), dtype=np.uint8)
                else:
                    px = _image_rgba(F, cmap or _default_cmap(), lo, hi)
            else:
                # (masked: a value not finite, or one the norm can't map, a LogNorm's nonpositive ones: transparent)
                bad = ~np.isfinite(F) | (np.isnan(t) if t.dtype.kind == "f" else False)
                name = cmap or _default_cmap()
                from _graphics import cmap_table
                tab = cmap_table(name) if isinstance(name, str) else None
                if not isinstance(name, str) and hasattr(name, "_table"):
                    # (a colormap object, matplotlib's own or a custom one: its pixels as matplotlib draws them,
                    # cmap(norm(A), bytes=True), each color's alpha kept; NaN and +-inf, which imshow masks, transparent)
                    if t.dtype.kind in "iu":
                        # (a BoundaryNorm's indices: entries of the table, below it the first, above it the last)
                        px = np.asarray(name(t, bytes=True), dtype=np.uint8)
                        if bad.any():
                            px[bad] = np.asarray(name(np.array([np.nan]), bytes=True), dtype=np.uint8)[0]
                    else:
                        px = np.asarray(name(np.where(bad, np.nan, t), bytes=True), dtype=np.uint8)
                elif tab is not None:
                    # (matplotlib's table of N colors, each value times 255 truncated to a byte, as it renders)
                    n = len(tab)
                    lut = np.zeros((n + 1, 4), dtype=np.uint8)
                    for i in builtin_range(n):
                        lut[i] = tuple(int(v * 255) for v in tab[i]) + (255,)
                else:
                    n = 256
                    lut = np.zeros((257, 4), dtype=np.uint8)
                    for i in builtin_range(256):
                        r, g, b = _rgb(colormap(i / 255, name))
                        lut[i] = (r, g, b, 255)
                if isinstance(name, str) or not hasattr(name, "_table"):
                    # (matplotlib: index floor(N t), t clipped to [0, 1]; NaN and +-inf, which imshow masks, the "bad"
                    # color, transparent)
                    if t.dtype.kind in "iu":
                        idx = np.clip(t, 0, n - 1).astype(int)
                    else:
                        # (+-inf, a norm's values past either end (TwoSlopeNorm's), the last or the first color)
                        idx = np.clip(np.floor(np.where(np.isnan(t), 0.0, t) * n), 0, n - 1).astype(int)
                    idx = np.where(bad, n, idx)
                    px = lut[idx]
        if alpha is not None:
            px[:, :, 3] = (px[:, :, 3].astype(float) * float(alpha)).astype(np.uint8)
        sharp = interpolation in (None, "nearest", "none", "antialiased", "auto")
        # (an image of no rows or no columns: nothing drawn, as matplotlib's, its extent still the axes' limits)
        prim = Image(_png_url(px) if nr and nc else None, left, right, bottom, top,
                     first_row_y=top if origin == "upper" else bottom, first_col_x=left, pixelated=sharp,
                     what="image %d by %d" % (nr, nc), axes_frac=in_axes)
        if not (nr and nc):
            prim.options["hidden"] = True
        prim._px = px if nr and nc else None  # (its pixels, resampled where an axis is log when drawn)
        # (a log axis's view before the image, whose end set_extent keeps for a nonpositive one of the extent)
        before = {a: (self._xlim() if a == "x" else self._ylim()) for a in ("x", "y")
                  if self._opts.get(a + "scale") == "log" and not self._opts.get("_" + a + "fixed")}
        self._add(_zed(prim, kw))
        # (the axes' limits are the extent: y inverted when bottom > top, as with origin 'upper')
        # (and not an earlier invert_xaxis/invert_yaxis: the extent's limits are set, as matplotlib's)
        # (the extent's limits, its directions too, on an axis still autoscaling; one whose limits were set
        # keeps them, as matplotlib's)
        # (as matplotlib's set_extent: the extent's edges sticky, so later data's margins stop there; an axis still
        # autoscaling takes the extent as its view (auto=None), in the extent's direction, until other data)
        for a, lo_, hi_ in (("x", left, right), ("y", bottom, top)):
            self._opts.setdefault("_" + a + "sticky", []).extend([lo_, hi_])
            # (a log axis: matplotlib's set_xlim of the extent, a nonpositive end refused with its warning and the
            # view's kept, equal ends widened to the decades around them)
            if a in before:
                v_lo, v_hi = before[a]
                if lo_ <= 0 or hi_ <= 0:
                    import warnings
                    for end in (lo_, hi_):
                        if end <= 0:
                            warnings.warn("Attempt to set non-positive %slim on a log-scaled axis will be ignored." % a,
                                          UserWarning, stacklevel=2)
                    lo_, hi_ = (v_lo if lo_ <= 0 else lo_), (v_hi if hi_ <= 0 else hi_)
                self._set_lim(a, lo_, hi_, auto=None)
                continue
            if not self._opts.get("_" + a + "fixed"):
                for k in (a + "min", a + "max", "_" + a + "view_auto"):
                    self._opts.pop(k, None)
                self._opts[a + "invert"] = hi_ < lo_
                self._opts["_" + a + "view"] = (min(lo_, hi_), max(lo_, hi_))
                # (as matplotlib's set_extent sets it with set_xlim(auto=None): the axis's requests answered, then the
                # view given to the Axes sharing it)
                self._mark_read_axis(a)
                self._read_others(a)
                self._sync(a)
        self._opts["_image"] = True
        if aspect is None:
            pass
        elif aspect != "auto":
            self._opts["aspect_ratio"] = aspect
            self._opts["fit_aspect"] = True
        else:
            # (aspect='auto': the data fills the Axes box, an earlier aspect dropped, as matplotlib's)
            self._opts.pop("aspect_ratio", None)
            self._opts.pop("fit_aspect", None)
        art = _Artist(prim, "image.AxesImage")
        art.cmap, art._clim = (cmap or _default_cmap()), (lo, hi)
        if A.ndim == 3 and (norm is None or isinstance(norm, str) or hasattr(norm, "autoscale_None")):
            # (an RGB image has a norm too, scaled to its numbers (those out of range at its end), as matplotlib's, though
            # it isn't drawn through it)
            live = _norm_for(norm, vmin, vmax)
            seen = np.clip(A, 0, 255 if A.dtype.kind in "iu" else 1)
            seen = seen[np.isfinite(seen)] if A.dtype.kind == "f" else seen
            live.autoscale_None(seen if seen.size or not A.size else np.array([0.0]))
        # (its alpha, a number, as a colorbar's extensions take it)
        art._alpha = alpha if isinstance(alpha, (int, float)) else None
        # (a norm object's bounds as they are now, as matplotlib's get_clim reads its norm)
        if live is not None:
            # (its norm, im.norm, the one get_clim reads: a norm assigned later, its bounds)
            art.norm = live
            _watch_norm(art, prim, live)
        art.get_clim = (lambda: (art.norm.vmin, art.norm.vmax)) if live is not None else (lambda: art._clim)
        art.get_cmap = lambda: _cmap_object(art.cmap)

        def recolor(vlo, vhi):
            # (its pixels again, between other limits)
            q = Axes(self.figure, _Cell((0, 0, 1, 1))).imshow(
                A, cmap=cmap, alpha=alpha, origin=origin, interpolation=interpolation,
                **({"vmin": vlo, "vmax": vhi} if live is None else {"norm": live}))._prim
            prim.href, prim._px = q.href, q._px
        art._recolor = recolor
        # (the extent as given, its integers exact (2**54 + 1), as matplotlib's get_extent; the default one as floats)
        art.get_extent = lambda: list(given_extent) if given_extent is not None else [left, right, bottom, top]
        art.get_array = lambda: A
        art._ax = self
        return art

    # ---------------------------------------------------------------- settings
    def set_facecolor(self, color):
        """The Axes' background color, as matplotlib's Axes.set_facecolor (an invalid color its ValueError)."""
        from matplotlib.colors import to_rgba
        if color is None:
            color = rcParams["patch.facecolor"]  # (None: matplotlib's default patch face)
        rgba = to_rgba(color)  # (read now: a list changed later, or 'C0' under a later cycle, doesn't change it)
        self.__dict__["_facecolor_rgba"] = rgba
        self._style["facecolor"] = "none" if rgba[3] == 0 else to_color(rgba)

    set_fc = set_facecolor

    def get_facecolor(self):
        """The Axes' background color as RGBA: set_facecolor's, else rcParams' axes.facecolor as the Axes was
        made, as matplotlib's."""
        from matplotlib.colors import to_rgba
        rgba = self.__dict__.get("_facecolor_rgba")
        if rgba is None:
            rgba = to_rgba(self.__dict__.get("_facecolor0", rcParams["axes.facecolor"]))
        return rgba

    get_fc = get_facecolor

    def set_title(self, label, fontdict=None, **kw):
        # (the title at loc, rcParams['axes.titlelocation'] by default, kept for get_title; None is '', as
        # matplotlib's Text; label= by keyword too, as matplotlib's first parameter)
        s = label
        loc = kw.pop("loc", None)
        loc = rcParams["axes.titlelocation"] if loc is None else loc
        loc = _check_title_loc(loc)
        # (a dict given as fontsize= its fontdict, as base Sagebrush took it)
        if fontdict is None and isinstance(kw.get("fontsize"), dict):
            fontdict = kw.pop("fontsize")
        given, size = _text_size_arg(fontdict, kw)
        # (its size the rcParams default again when none is given, as matplotlib's set_title; checked before anything
        # changes)
        pt = _text_font_size(size) if given else _text_font_size(_rc_font("axes.titlesize"))
        s = "" if s is None else str(s)
        # (in the options, so clearing the Axes clears them; the location drawn the one set last)
        opts = self._opts
        opts.setdefault("_titles", {})[loc] = s
        opts["title"], opts["_title_drawn"] = s, loc
        if "s" in kw:
            # (s= is not a Text property: matplotlib's error after the title is set, not a second value for the text)
            raise AttributeError("Text.set() got an unexpected keyword argument 's'")
        self._opts["title_size"] = pt * PT if given else _rc_size("axes.titlesize", "large")
        # (the title's distance from the Axes, in points, as matplotlib's pad=; tight_layout measures it)
        if kw.get("pad") is not None:
            self._opts["_title_pad"] = float(kw["pad"])
        # (the title's Text, as matplotlib's, one per location: get_text/set_text read and change the title at loc.
        # It belongs to these options: once the Axes is cleared it keeps its text, and changing it doesn't change the
        # Axes, whose next set_title makes a new one, as matplotlib's cla makes new titles)
        from matplotlib.text import Text as Text_
        texts = opts.setdefault("_title_texts", {})
        if loc not in texts:
            def put(t):
                opts["_titles"][loc] = t
                if opts.get("_title_drawn") == loc:
                    opts["title"] = t
            texts[loc] = Text_._bound(lambda: opts["_titles"][loc], put)
            texts[loc]._x = {"left": 0.0, "center": 0.5, "right": 1.0}[loc]
        t = texts[loc]
        # (y: rcParams['axes.titley'] by default, 1.0 when that is None; the alignments loc and 'baseline', each
        # call, unless given)
        y = kw.get("y")
        y = rcParams.get("axes.titley") if y is None else y
        t._y = 1.0 if y is None else y
        color = _text_color_arg(fontdict, kw)
        if color is not None:
            opts.setdefault("_title_colors", {})[loc] = to_color(color)
        for d in (fontdict if isinstance(fontdict, dict) else {}, kw):
            if "alpha" in d:
                _patches_mod()._check_alpha(d["alpha"])
                t._alpha = d["alpha"]
            t._visible = bool(d.get("visible", t._visible))
        # (its weight rcParams['axes.titleweight'] again when none is given, as matplotlib's)
        from matplotlib.text import _font_weight, _weight_arg
        heavy, weight = _weight_arg(fontdict, kw, update=False)
        weight = weight if heavy else _font_weight(rcParams["axes.titleweight"])
        t._ha, t._va, t._size, t._weight = loc, "baseline", pt, weight
        if isinstance(fontdict, dict):
            _text_props(t, fontdict)
        _text_props(t, kw)
        return t

    def _label_text(self, a, s, fontdict, labelpad, kw):
        """set_xlabel/set_ylabel (a 'x' or 'y'): the label kept for get_xlabel/get_ylabel, and its Text, as
        matplotlib's: the same one each time (the Axis' label, kept when the Axes is cleared), its text the Axes',
        its font size the one given, else kept (rcParams['axes.labelsize'] when the Axes was made or cleared), loc
        (rcParams['xaxis.labellocation'] / ['yaxis.labellocation']) its place and alignment"""
        given, size = _text_size_arg(fontdict, kw)
        pt = _text_font_size(size) if given else None
        pos = ("x", "horizontalalignment", "ha") if a == "x" else ("y", "horizontalalignment", "ha")
        places = ({"left": (0, "left"), "center": (0.5, "center"), "right": (1, "right")} if a == "x" else
                  {"bottom": (0, "left"), "center": (0.5, "center"), "top": (1, "right")})
        loc = kw.get("loc")
        if loc is not None and any(k in kw for k in pos):
            raise TypeError("Specifying 'loc' is disallowed when any of its corresponding low level keyword arguments "
                            "(%r) are also supplied" % list(pos))
        if loc is None and not any(k in kw for k in pos):
            loc = rcParams[a + "axis.labellocation"]
        if loc is not None and loc not in places:
            raise ValueError("%r is not a valid value for loc; supported values are %s"
                             % (loc, ", ".join(map(repr, places))))
        self._opts[a + "label"] = "" if s is None else str(s)
        if "s" in kw:
            # (s= is not a Text property: matplotlib's error after the label is set, not a second value for the text)
            raise AttributeError("'Text' object has no property 's'")
        if given:
            self._opts[a + "label_size"] = pt * PT
        color = _text_color_arg(fontdict, kw)
        if color is not None:
            self._opts[a + "label_color"] = to_color(color)
        if labelpad is not None and a == "y":
            self._opts["ylabel_pad"] = float(labelpad) * PT
        t = self._label_texts()[a]
        if pt is not None:
            t._size = pt
        from matplotlib.text import _font_weight, _weight_arg
        heavy, weight = _weight_arg(fontdict, kw)
        if heavy:
            t._weight = weight
        else:
            _font_weight(t._weight)  # (a light one's warning, as it is drawn)
        # (fontdict's properties, then loc's place and alignment, then the keywords, as matplotlib's)
        if isinstance(fontdict, dict):
            _text_props(t, fontdict)
        if loc is not None:
            xy = places[loc][0]
            if a == "x":
                t._x = xy
            else:
                t._y = xy
            t._ha = places[loc][1]
        _text_props(t, kw)
        if "visible" in kw:
            t._visible = bool(kw["visible"])
        if "alpha" in kw:
            t._alpha = None if kw["alpha"] is None else float(kw["alpha"])
        return t

    def _label_texts(self):
        """the x and y labels' Texts, as made with the Axes (their font size rcParams['axes.labelsize'] then)"""
        from matplotlib.text import Text as Text_
        texts = self.__dict__.get("_texts")
        if texts is None:
            texts = self._texts = {}
            for a in ("x", "y"):
                texts[a] = Text_._bound((lambda a: lambda: self._opts.get(a + "label", ""))(a),
                                        (lambda a: lambda t: self._opts.update({a + "label": t}))(a))
            self._reset_label_texts()
        return texts

    def _reset_label_texts(self):
        # (as matplotlib's Axis.clear: the labels' size rcParams['axes.labelsize'] when the Axes was made or last
        # cleared, their place and alignment the defaults)
        texts = self.__dict__.get("_texts")
        if texts is None:
            return
        size = _text_font_size(self.__dict__.get("_label_fs", _label_font_now()))
        for a, xy, va in (("x", (0.5, 0), "top"), ("y", (0, 0.5), "bottom")):
            t = texts[a]
            (t._x, t._y), t._ha, t._va, t._size = xy, "center", va, size
            t._weight = self.__dict__.get("_label_fw", rcParams["axes.labelweight"])

    def _label_bold(self, a):
        # (the label's weight: its Text's, else rcParams['axes.labelweight'] when the Axes was made or cleared)
        from matplotlib.text import _is_bold
        t = (self.__dict__.get("_texts") or {}).get(a)
        return t._bold() if t is not None else _is_bold(self.__dict__.get("_label_fw", "normal"))

    def _title_bold(self):
        t = self._opts.get("_title_texts", {}).get(self._opts.get("_title_drawn"))
        return t is not None and t._bold()

    def _set_tick_weight(self, a, minor, weight):
        # (this Axes' own, as matplotlib's tick labels; one weight for the axis's labels, one for its minor ones)
        self._opts["_%s%s_weight" % (a, "minor" if minor else "tick")] = weight

    def _tick_weight(self, a, which="tick"):
        """'bold' or None: axis a's tick labels' weight (which 'minor': its minor ones'), as set_xticks(..., fontweight=)
        or set_xticklabels gives it, else rcParams['font.weight'] when the Axes was made or cleared; None (a): that one,
        the offset text's"""
        return _weight_opt(self._opts.get("_%s%s_weight" % (a, which), self._style.get("_tick_weight", "normal")))

    def get_title(self, loc="center"):
        """the title at loc ('left', 'center' or 'right'), '' when none was set there, as matplotlib's"""
        return self._opts.get("_titles", {}).get(_check_title_loc(loc), "")

    def set_xlabel(self, xlabel, fontdict=None, labelpad=None, **kw):
        return self._label_text("x", xlabel, fontdict, labelpad, kw)

    def _label_drawn(self, a):
        # (a label not visible, or fully transparent, isn't drawn: its Text's visible and alpha, kept as matplotlib's
        # (set_xlabel's visible=/alpha=, the Text's set_visible/set_alpha, kept when the Axes is cleared); its text is
        # still the label's, get_xlabel's)
        t = (self.__dict__.get("_texts") or {}).get(a)
        return bool(self._opts.get(a + "label")) and (t is None or (t._visible and t._alpha != 0))

    def _titles_drawn(self):
        """[(loc, text, size in pixels, color or None, weight, alpha or None)]: the titles there are to draw"""
        from matplotlib.text import _is_bold
        o = self._opts
        texts, colors = o.get("_title_texts", {}), o.get("_title_colors", {})
        return [(loc, s, texts[loc]._size * PT, colors.get(loc), "bold" if _is_bold(texts[loc]._weight) else "normal", texts[loc]._alpha)
                for loc, s in o.get("_titles", {}).items()
                if s and texts[loc]._visible and texts[loc]._alpha != 0]

    def get_xlabel(self):
        return self._opts.get("xlabel", "")

    def get_ylabel(self):
        return self._opts.get("ylabel", "")

    def set_ylabel(self, ylabel, fontdict=None, labelpad=None, **kw):
        return self._label_text("y", ylabel, fontdict, labelpad, kw)

    def tick_params(self, axis="both", labelsize=None, **kw):
        if axis not in ("x", "y", "both"):
            raise ValueError("%r is not a valid value for axis. Supported values are 'x', 'y', 'both'" % (axis,))
        # (of the major ticks, the minor ones or both: which, 'major' by default, as matplotlib's; checked before
        # anything changes)
        which = kw.get("which", "major")
        if which not in ("major", "minor", "both"):
            raise ValueError("%r is not a valid value for which. Supported values are 'major', 'minor', 'both'" % (which,))
        rot = _labelrotation(kw["labelrotation"]) if "labelrotation" in kw else None
        # (grid_color, grid_alpha, grid_linewidth, grid_linestyle...: the grid lines' style)
        gs = {k[5:]: v for k, v in kw.items() if k.startswith("grid_")}
        if gs or kw.get("reset"):
            from matplotlib import _grid
            _grid.tick_params(self, axis, which, _grid.changes(gs), kw.get("reset"))
        for a in ("x", "y"):
            if axis not in (a, "both"):
                continue
            # (the major ticks' size is also the one the locators' tick space goes by (_tick_size), until reset)
            if kw.get("reset") and which != "minor":
                self._opts.pop("_" + a + "tick_space_size", None)
            if labelsize is not None:
                self._opts[a + "tick_size"] = _size_px(labelsize, 10)
                if which != "minor":
                    self._opts["_" + a + "tick_space_size"] = self._opts[a + "tick_size"]
        # (labelrotation: the major labels', the minor ones' or both, by which, as matplotlib's; one angle mod 360, None
        # upright; kept (_kw) as matplotlib's Axis keeps its tick parameters. reset=True: matplotlib's remakes the ticks
        # of both kinds from those kept, which='s cleared first: a rotation given another way (set_yticks(rotation=))
        # is lost, another kind's labelrotation stays)
        for a in ("x", "y"):
            if axis not in (a, "both"):
                continue
            for kind, key in (("major", a + "tick_rotation"), ("minor", "_" + a + "minor_rotation")):
                kept = "_" + key.lstrip("_") + "_kw"
                if kw.get("reset") and which in (kind, "both"):
                    self._opts.pop(kept, None)
                if kw.get("reset"):
                    if self._opts.get(kept) is None:
                        self._opts.pop(key, None)
                    else:
                        self._opts[key] = self._opts[kept]
                if rot is not None and which in (kind, "both"):
                    self._opts[key] = self._opts[kept] = rot
        # (labelbottom/labelleft: whether the tick labels are shown)
        keys = {"major": ("tick_labels",), "minor": ("minor_labels",), "both": ("tick_labels", "minor_labels")}[which]
        # (a twin's (twinx) y tick labels on the right: labelright)
        twin = "_twin_host" in self.__dict__
        # (bottom/left: whether the tick marks are drawn, as matplotlib's; a twin's on the right)
        marks = {"major": ("tick_marks",), "minor": ("minor_marks",), "both": ("tick_marks", "minor_marks")}[which]
        for a, name in (("x", "bottom"), ("y", "right" if twin else "left")):
            # (reset=True: those of which= drawn again first, as matplotlib's remade ticks)
            if kw.get("reset") and axis in (a, "both"):
                for k in marks:
                    self._opts.pop(a + k, None)
            if kw.get(name) is not None and axis in (a, "both"):
                for k in marks:
                    self._opts[a + k] = bool(kw[name])
        for a, name, other in (("x", "labelbottom", "labeltop"),
                               ("y", "labelright" if twin else "labelleft", "labelleft" if twin else "labelright")):
            if kw.get(name) is not None and axis in (a, "both"):
                for k in keys:
                    self._opts[a + k] = bool(kw[name])
            # (labels moved to the other side (labeltop, labelright) are still the Axis' tick labels: not drawn
            # here, but read back, as matplotlib's)
            if kw.get(other) is not None and axis in (a, "both"):
                for k in keys:
                    self._opts["_" + a + k + "_other"] = bool(kw[other])

    def _draw_rect(self):
        """where the panel is drawn, (left, top, width, height) fractions of the figure, after _panel(): its rect;
        a colorbar's beside a 3-D Axes (placed as matplotlib places it) where matplotlib puts it"""
        if getattr(self, "_cb_exact", False):
            b = self.get_position()
            return (b.x0, 1 - b.y1, b.width, b.height)
        return self._rect

    def get_position(self, original=False):
        """Where the Axes is, a Bbox in figure coordinates (matplotlib's); its aspect applied first, as matplotlib's
        get_position applies it (adjustable 'datalim': the limits moved)."""
        from matplotlib._axes_geometry import position
        # (not a colorbar's Axes: its locator places it when drawn, as matplotlib's get_position skips apply_aspect
        # for an Axes with a locator)
        if not original and getattr(self, "_cb_of", None) is None:
            self._apply_aspect()
        return position(self, original)

    def _apply_aspect(self):
        # (a colorbar's axes takes its box aspect when first drawn, as
        # matplotlib's colorbar locator gives it; adjustable 'datalim': the
        # limits moved as the figure is drawn)
        if getattr(self, "_cb_of", None) is not None:
            self._cb_drawn = True
        if self._opts.get("aspect_ratio") is not None and self.get_adjustable() == "datalim":
            from matplotlib._axes_geometry import apply_aspect
            apply_aspect(self)
        # (the box it leaves kept, with the whole one it was made in, until it is applied again, as matplotlib's active
        # position: limits or an aspect set since don't move it)
        if self._opts.get("aspect_ratio") is None and self.__dict__.get("_box_aspect") is None:
            self._active_box = None
        else:
            from matplotlib._axes_geometry import position
            self._active_box = position(self, peek=True), position(self, True)

    def set_position(self, pos, which="both"):
        if which == "active":
            # (matplotlib's apply_aspect puts the active position back from the original one before it is read or drawn)
            return
        from matplotlib._axes_geometry import set_position
        for ax in self._twins():
            set_position(ax, pos)
        self.set_in_layout(False)  # (placed by hand: out of the layout, as matplotlib's)

    def contourf(self, *args, levels=None, cmap=None, colors=None, extend="neither", alpha=None, vmin=None, vmax=None, **kw):
        """Filled contours of Z (on its index grid, or over X, Y): drawn as
        one picture of the bands, as matplotlib's rasterized output looks."""
        import numpy as np
        if colors is not None and cmap is not None:
            raise ValueError("Either colors or cmap must be None")
        cmap = _cmap(cmap)
        if len(args) >= 3:
            X, Y, Z = args[0], args[1], args[2]
            if len(args) > 3 and levels is None:
                levels = args[3]
        else:
            X = Y = None
            Z = args[0]
            if len(args) > 1 and levels is None:
                levels = args[1]
        Zin = np.asarray(Z)
        Z = np.asarray(Z, dtype=float)
        ny, nx = Z.shape
        norm, locator = kw.pop("norm", None), kw.pop("locator", None)
        from matplotlib.colors import LogNorm, Normalize
        # (log levels and layers for a LogNorm given, as matplotlib's isinstance test; a 'log' scale name's norm made
        # here is not one there)
        logscale = isinstance(norm, LogNorm)
        if isinstance(norm, str):
            # (a scale's name: its norm, as matplotlib's, for 'linear' and 'log'; the others ('symlog', 'asinh', ...)
            # not supported here yet: the levels' linear colors, as before)
            norm = _norm_for(norm, None, None) if norm in ("linear", "log") else None
        if norm is None and (vmin is not None or vmax is not None):
            norm = Normalize()
        if norm is not None:
            # (vmin and vmax set on the norm, given or made, as matplotlib's ContourSet does)
            if vmin is not None:
                norm.vmin = vmin
            if vmax is not None:
                norm.vmax = vmax
        finite = Z[np.isfinite(Z)]
        if logscale and finite.size and float(finite.min()) <= 0:
            # (matplotlib masks them, warning, whether the levels are given or not; nothing drawn there)
            import warnings
            warnings.warn("Log scale: values of z <= 0 have been masked", UserWarning, stacklevel=2)
        levels = _contour_levels(Z, levels, locator, logscale, extend, Zin.dtype == bool)
        L = [float(v) for v in levels]
        if any(math.isnan(v) for v in L):
            raise ValueError("lower_level and upper_level cannot be NaN")
        # (colors given: matplotlib's NoNorm, the norm not kept, nor its log colorbar)
        cs = ContourSet(L, cmap, colors, extend, alpha, norm=None if colors is not None else norm, log=logscale)
        cs.levels = levels
        x0, x1 = (float(np.min(X)), float(np.max(X))) if X is not None else (0.0, float(nx - 1))
        y0, y1 = (float(np.min(Y)), float(np.max(Y))) if Y is not None else (0.0, float(ny - 1))
        # (an infinite value invalid, as a NaN, as matplotlib's masked_invalid; under a log norm the values at or
        # below 0 masked too, before the bands are found: no band drawn around them)
        valid = np.isfinite(Z)
        if logscale:
            valid &= ~(Z <= 0)
        Z = np.where(valid, Z, np.nan)
        corner_mask = kw.pop("corner_mask", None)
        if corner_mask is None:
            corner_mask = rcParams.get("contour.corner_mask", True)
        Zs = _fine(Z, X, Y, x0, x1, y0, y1, corner_mask=bool(corner_mask))
        if Zs is None:
            # (a grid that is not rectangular: at most about 640 x 512 of its own samples)
            sx, sy = max(1, -(-nx // 640)), max(1, -(-ny // 512))
            Zs = Z[::sy, ::sx]
        # (each band lower < z <= upper, as matplotlib's filled contours; the data's minimum, at the first level, in
        # the first band)
        idx = np.digitize(Zs, np.array(L), right=True)
        valid_z = Z[~np.isnan(Z)]  # (the data left after masking: its minimum at the first level is in the first band)
        if valid_z.size and float(valid_z.min()) == L[0]:
            idx[Zs == L[0]] = 1
        # (NaN: no band, transparent; under a log norm a value at or below 0 too, as matplotlib masks it)
        idx[np.isnan(Zs)] = len(cs._lut)
        if logscale:
            idx[~np.isnan(Zs) & (Zs <= 0)] = len(cs._lut)
        palette = cs._lut + [(0, 0, 0, 0)]
        if len(palette) <= 256:
            # (a palette picture: one byte, the band, per sample; its first row is y1's)
            url = _png_url(idx.astype(np.uint8)[::-1], palette)
        else:
            # (more colors than a palette holds: each sample's color)
            url = _png_url(np.array(palette, dtype=np.uint8)[idx[::-1]])
        self._add(Image(url, x0, x1, y0, y1, first_row_y=y1, first_col_x=x0,
                        pixelated=True, what="filled contours, %d levels from %s to %s" % (len(L), _short(L[0]), _short(L[-1]))))
        self._opts.setdefault("xmin", x0)
        self._opts.setdefault("xmax", x1)
        self._opts.setdefault("ymin", y0)
        self._opts.setdefault("ymax", y1)
        self._opts["margins"] = 0
        cs._ax = self
        return cs

    def set_xlim(self, left=None, right=None, **kw):
        left, right, auto, emit = _lim_args("x", left, right, kw)
        return _lim_result(self.get_xscale() == "log", (left, right), self._set_lim("x", left, right, auto, emit), self._xlim())

    def set_ylim(self, bottom=None, top=None, **kw):
        bottom, top, auto, emit = _lim_args("y", bottom, top, kw)
        return _lim_result(self.get_yscale() == "log", (bottom, top), self._set_lim("y", bottom, top, auto, emit), self._ylim())

    def _set_lim(self, a, lo, hi, auto=False, emit=True):
        # (emit False: the Axes sharing the axis not told, as matplotlib's)
        sync = self._sync if emit else (lambda a: None)
        if lo is None or hi is None:
            # (a limit not given: the view read first, its pending autoscale taken, as matplotlib's _set_lim reads
            # viewLim before the limits set answer the requests)
            self._xlim() if a == "x" else self._ylim()
        self._mark_read_axis(a, group=emit)
        if emit:
            self._read_others(a)
        # (a nonpositive limit of a log axis: matplotlib's warning for each, and that limit ignored, the view's kept;
        # then the identical-limits warning, if the limits are now equal)
        if self._opts.get(a + "scale") == "log" and self._opts.get("log_autoscale") != "domain" \
                and any(v is not None and v <= 0 for v in (lo, hi)):
            import warnings
            view = self._xlim() if a == "x" else self._ylim()
            if lo is not None and lo <= 0:
                warnings.warn("Attempt to set non-positive %slim on a log-scaled axis will be ignored." % a, UserWarning, stacklevel=3)
                lo = view[0]
            if hi is not None and hi <= 0:
                warnings.warn("Attempt to set non-positive %slim on a log-scaled axis will be ignored." % a, UserWarning, stacklevel=3)
                hi = view[1]
        # (a limit not given is the view's, before the identical-limits check, as matplotlib's)
        if (lo is None) != (hi is None):
            view = self._xlim() if a == "x" else self._ylim()
            lo = view[0] if lo is None else lo
            hi = view[1] if hi is None else hi
        if lo is not None and self._opts.get(a + "scale") == "log" and not (math.isfinite(lo) and math.isfinite(hi)):
            # (a NaN or infinity from a 0-d array: matplotlib's LogLocator gives 1 to 10, in the limits' direction)
            lo, hi = (10, 1) if lo > hi else (1, 10)
        _same_limits(lo, hi, a)
        if lo is not None and lo == hi and self._opts.get("log_autoscale") != "domain":
            # (widened now, on the scale it has now, as matplotlib's _set_lim)
            from _graphics import _mpl_log_set_lim, _mpl_set_lim
            lo, hi = (_mpl_log_set_lim if self._opts.get(a + "scale") == "log" else _mpl_set_lim)(lo, hi)
        # (auto: True autoscales the axis again from the next data, the limits given its view until then; None keeps
        # it as it was, autoscaling or not; False, the default, stops it, as matplotlib's)
        given = auto
        if auto is None:
            # (this Axes' own flag, which a set_xlim(emit=False) on an Axes sharing the axis leaves as it was)
            auto = self._autoscale_on(a)
        if auto:
            view = self._xlim() if a == "x" else self._ylim()
            lo = view[0] if lo is None else lo
            hi = view[1] if hi is None else hi
            for k in (a + "min", a + "max", "_" + a + "fixed", "_" + a + "view_auto"):
                self._opts.pop(k, None)
            if emit and given:
                # (the Axes sharing the axis autoscale again too, those whose limits were set or whose autoscaling
                # alone was off, as matplotlib's set_xlim passes auto on to them; auto=None leaves their flags)
                for ax in self._group(a):
                    if ax is not self:
                        for k in ("_" + a + "off", a + "min", a + "max", "_" + a + "fixed", "_" + a + "auto_kept"):
                            ax._opts.pop(k, None)
            self._opts[a + "invert"] = bool(hi < lo)
            self._opts["_" + a + "view"] = (min(lo, hi), max(lo, hi))
            sync(a)
            return lo, hi
        if lo is None and hi is None:
            # (no limits and auto False: the axis stops autoscaling where it is, as matplotlib's set_xlim())
            lo, hi = self._xlim() if a == "x" else self._ylim()
        # (an axis inverted by invert_xaxis/invert_yaxis while autoscaled:
        # the limit not given is the view's, as matplotlib's, and the given
        # ones say the direction from then on)
        if self._opts.get(a + "invert") and (lo is not None or hi is not None):
            view = self._xlim() if a == "x" else self._ylim()
            lo = view[0] if lo is None else lo
            hi = view[1] if hi is None else hi
            self._opts[a + "invert"] = False
        elif (lo is None) != (hi is None):
            # (one limit given: the other is the view's now, the shared one's
            # for a shared axis, and stays as more data comes, as
            # matplotlib's, which stops autoscaling the axis)
            view = self._xlim() if a == "x" else self._ylim()
            lo = view[0] if lo is None else lo
            hi = view[1] if hi is None else hi
        # (limits set: the axis no longer autoscales, as matplotlib's set_xlim (auto False, the default), nor do the
        # Axes sharing it; auto=True autoscales again, auto=None leaves each as it was; an image keeps fixed limits)
        if lo is not None or hi is not None:
            for ax in self._group(a):
                if ax is self or emit or auto is None:
                    ax._opts.pop("_" + a + "auto_kept", None)
                else:
                    ax._opts["_" + a + "auto_kept"] = (ax._autoscale_on(a), auto is False)
                ax._opts.pop("_" + a + "off", None)  # (the limits are the group's again)
                if auto:
                    ax._opts.pop("_" + a + "fixed", None)
                elif auto is not None:
                    ax._opts["_" + a + "fixed"] = True
        if lo is not None:
            self._opts[a + "min"] = lo
        if hi is not None:
            self._opts[a + "max"] = hi
        self._opts.pop("_" + a + "view", None)
        sync(a)
        return lo, hi

    def _invert(self, a):
        # (its limits read first, as matplotlib's get_xlim in invert_xaxis: the pending autoscale of both axes)
        self._stale("x")
        self._stale("y")
        self._settle()
        # (as matplotlib's Axis.set_inverted: limits that were set are
        # swapped; an autoscaled axis stays autoscaled, the other way round)
        lo, hi = self._opts.get(a + "min"), self._opts.get(a + "max")
        if (lo is None or hi is None) and not self._opts.get("_" + a + "off") \
                and any(g is not self and g._opts.get("_" + a + "off") for g in self._group(a)):
            # (matplotlib's set_inverted reads the view first: a shared view another Axes holds with its autoscaling
            # alone off is autoscaled now by this one, with the data it has since, then turned)
            self._xlim() if a == "x" else self._ylim()
            lo, hi = self._opts.get(a + "min"), self._opts.get(a + "max")
        if lo is not None and hi is not None:
            self._opts[a + "min"], self._opts[a + "max"] = hi, lo
        else:
            if self._opts.get("_" + a + "view") is None and not self._has_data(a):
                # (no finite data: the view as it is now held, a view set, as matplotlib's set_inverted sets it; it
                # stays when the scale changes, and data asks it to autoscale again)
                self._opts["_" + a + "view"] = tuple(sorted(self._xlim() if a == "x" else self._ylim()))
            self._opts[a + "invert"] = not self._opts.get(a + "invert", False)
            # (a view held: in increasing order, the invert flag giving its direction)
            if self._opts.get("_" + a + "view") is not None:
                self._opts["_" + a + "view"] = tuple(sorted(self._opts["_" + a + "view"]))
        # (the view inverted is a view set, no longer one only autoscaling made, as matplotlib's set_inverted sets it)
        for ax in self._group(a):
            ax._opts.pop("_" + a + "view_auto", None)
        self._sync(a)

    def invert_xaxis(self):
        """Invert the x axis: its values decrease from left to right."""
        self._invert("x")

    def invert_yaxis(self):
        """Invert the y axis: its values decrease upwards."""
        self._invert("y")

    def xaxis_inverted(self):
        """Whether the x axis is inverted (its left limit above its right)."""
        lo, hi = self._xlim()
        return bool(hi < lo)

    def yaxis_inverted(self):
        """Whether the y axis is inverted (its bottom limit above its top)."""
        lo, hi = self._ylim()
        return bool(hi < lo)

    def get_xlim(self):
        """The x limits (left, right), numpy floats as matplotlib's."""
        import numpy as np
        self.__dict__.get("_stale_view", set()).discard("x")  # (the view made now, as matplotlib's unstale)
        return tuple(np.float64(v) for v in self._xlim())

    def get_ylim(self):
        """The y limits (bottom, top), numpy floats as matplotlib's."""
        import numpy as np
        self.__dict__.get("_stale_view", set()).discard("y")
        return tuple(np.float64(v) for v in self._ylim())

    def _stale(self, a):
        """a shared axis whose autoscaling was asked while another of its Axes kept its limits: autoscaled now, by
        this read, if this Axes autoscales it, else left as it is, as matplotlib's lazy autoscale_view runs on the
        Axes read first"""
        if self._opts.get("_" + a + "stale"):
            for g in self._group(a):
                g._opts.pop("_" + a + "stale", None)
            if not self._opts.get("_" + a + "fixed"):
                from matplotlib._axes_geometry import _autoscale_now
                _autoscale_now(self, a)

    def _xlim(self):
        # (any limit read takes the pending autoscale of both axes, as matplotlib's _unstale_viewLim)
        self._stale("x")
        self._stale("y")
        self._settle()
        self._mark_read()
        # (views only autoscaling made are computed by this read, both axes', as matplotlib's lazy ones: set from now on)
        self._opts.pop("_xview_auto", None)
        self._opts.pop("_yview_auto", None)
        p = self._panel()
        r = p.ranges(500, 400)
        return (r[0], r[1])

    def _ylim(self):
        # (any limit read takes the pending autoscale of both axes, as matplotlib's _unstale_viewLim)
        self._stale("x")
        self._stale("y")
        self._settle()
        self._mark_read()
        # (views only autoscaling made are computed by this read, both axes', as matplotlib's lazy ones: set from now on)
        self._opts.pop("_xview_auto", None)
        self._opts.pop("_yview_auto", None)
        p = self._panel()
        r = p.ranges(500, 400)
        return (r[2], r[3])

    def set_xscale(self, s, **kw):
        _log_base(s, kw, "x")
        if _scale_lims_kind(s) != _scale_lims_kind(self._opts.get("xscale", "linear")):
            # (matplotlib autoscales on a scale set only when the major locator's default limits change: linear,
            # symlog and asinh share theirs; log and logit have their own)
            if self._autoscale_on("x"):
                self._request("x")
        # (the scale's default locators and formatters, as matplotlib's set_xscale: of every Axes sharing the axis,
        # whose locators are shared (the fixed major ticks go in _rescale_views); the labels' rotation, each Axes' own,
        # kept)
        for ax in self._group("x"):
            for k in ("_xminor", "_xminorfmt", "_xfmt", "xticklabels_pos", "_xsubs"):
                ax._opts.pop(k, None)
            if s == "log" and kw.get("subs") is not None:
                ax._opts["_xsubs"] = kw["subs"]  # (the minor ticks of each decade)
        self._group("x")[0].__dict__["_ticks_of_x"] = self._scale_owner("x")
        old = self._opts.get("xscale", "linear")
        if _scale_lims_kind(s) != _scale_lims_kind(old) and self._opts.pop("_xview_auto", False):
            self._opts.pop("_xview", None)  # (a view autoscaled without data and not read yet: the new scale's)
        self._opts["xscale"] = s
        self._opts.pop("xwarp", None)  # (a boundary colorbar's own scale, replaced)
        _unwarn(self, "x")
        if _rescale_views(self, "x", old) and self._autoscale_on("x") \
                and any(g._opts.get("_xoff") for g in self._group("x")):
            # (matplotlib's set_xscale autoscales the shared view now, with an Axes whose autoscaling alone is off)
            self._xlim()
        if _scale_lims_kind(s) != _scale_lims_kind(old) and self._autoscale_on("x"):
            # (and that autoscale reads the view (viewLim), which takes every autoscale pending on both axes of the
            # Axes sharing them, as matplotlib's _unstale_viewLim: nothing is left pending for a later join)
            self._mark_read()
            self._read_others("x")
            self._read_others("y")
        self._sync("x")

    def set_yscale(self, s, **kw):
        _log_base(s, kw, "y")
        if _scale_lims_kind(s) != _scale_lims_kind(self._opts.get("yscale", "linear")):
            # (matplotlib autoscales on a scale set only when the major locator's default limits change: linear,
            # symlog and asinh share theirs; log and logit have their own)
            if self._autoscale_on("y"):
                self._request("y")
        # (the scale's default locators and formatters, as matplotlib's set_yscale: of every Axes sharing the axis,
        # whose locators are shared (the fixed major ticks go in _rescale_views); the labels' rotation, each Axes' own,
        # kept)
        for ax in self._group("y"):
            for k in ("_yminor", "_yminorfmt", "_yfmt", "yticklabels_pos", "_ysubs"):
                ax._opts.pop(k, None)
            if s == "log" and kw.get("subs") is not None:
                ax._opts["_ysubs"] = kw["subs"]  # (the minor ticks of each decade)
        self._group("y")[0].__dict__["_ticks_of_y"] = self._scale_owner("y")
        old = self._opts.get("yscale", "linear")
        if _scale_lims_kind(s) != _scale_lims_kind(old) and self._opts.pop("_yview_auto", False):
            self._opts.pop("_yview", None)  # (a view autoscaled without data and not read yet: the new scale's)
        self._opts["yscale"] = s
        self._opts.pop("ywarp", None)  # (a boundary colorbar's own scale, replaced)
        _unwarn(self, "y")
        if _rescale_views(self, "y", old) and self._autoscale_on("y") \
                and any(g._opts.get("_yoff") for g in self._group("y")):
            # (matplotlib's set_yscale autoscales the shared view now, with an Axes whose autoscaling alone is off)
            self._ylim()
        if _scale_lims_kind(s) != _scale_lims_kind(old) and self._autoscale_on("y"):
            # (and that autoscale reads the view (viewLim), which takes every autoscale pending on both axes of the
            # Axes sharing them, as matplotlib's _unstale_viewLim: nothing is left pending for a later join)
            self._mark_read()
            self._read_others("x")
            self._read_others("y")
        self._sync("y")

    def get_xscale(self):
        return self._opts.get("xscale", "linear") if self._opts.get("xwarp") is None else "function"

    def get_yscale(self):
        return self._opts.get("yscale", "linear") if self._opts.get("ywarp") is None else "function"

    # (semilogx, semilogy and loglog as matplotlib's: the axis made a log
    # one, with the scale's keywords, then plot with the rest)
    def semilogx(self, *args, **kwargs):
        d = {k: v for k, v in kwargs.items() if k in ["base", "subs", "nonpositive", "basex", "subsx", "nonposx"]}
        self.set_xscale("log", **d)
        return self.plot(*args, **{k: v for k, v in kwargs.items() if k not in d})

    def semilogy(self, *args, **kwargs):
        d = {k: v for k, v in kwargs.items() if k in ["base", "subs", "nonpositive", "basey", "subsy", "nonposy"]}
        self.set_yscale("log", **d)
        return self.plot(*args, **{k: v for k, v in kwargs.items() if k not in d})

    def loglog(self, *args, **kwargs):
        dx = {k: v for k, v in kwargs.items() if k in ["base", "subs", "nonpositive", "basex", "subsx", "nonposx"]}
        self.set_xscale("log", **dx)
        dy = {k: v for k, v in kwargs.items() if k in ["base", "subs", "nonpositive", "basey", "subsy", "nonposy"]}
        self.set_yscale("log", **dy)
        return self.plot(*args, **{k: v for k, v in kwargs.items() if k not in {*dx, *dy}})

    def set_xticks(self, ticks, labels=None, **kw):
        return self._set_ticks("x", ticks, labels, kw)

    def set_yticks(self, ticks, labels=None, **kw):
        return self._set_ticks("y", ticks, labels, kw)

    def _set_ticks(self, a, ticks, labels, kw):
        # (matplotlib's Axis.set_ticks: a fixed locator, major or minor=True; labels set with it, keywords other than
        # minor only with labels; ticks set later without labels keep the formatter, labels following their values)
        kw = dict(kw)
        minor = kw.pop("minor", False)
        if labels is None and kw:
            raise ValueError("Incorrect use of keyword argument %r. Keyword arguments other than 'minor' modify the "
                             "text labels and can only be used if 'labels' are passed as well." % next(iter(kw)))
        vals = [float(t) for t in ticks]
        if minor:
            # (the minor locator of every Axes sharing the axis, as matplotlib's shared axes share it; the view
            # widened before the labels are checked, as matplotlib sets the locator first)
            for ax in self._group(a):
                ax._opts["_" + a + "minor"] = vals
            self._ticks_view(a, vals)
            if labels is not None:
                self._set_ticklabels(a, labels, kw, minor=True)
            return
        if self._opts.get("_" + a + "fmt") is None and self._opts.get(a + "ticklabels") is not None \
                and self._opts.get(a + "ticks") is not None:
            # (labels another call set with ticks (a bar's tick_label): matplotlib's labels by value)
            self._opts["_" + a + "fmt"] = ("dict", dict(zip(self._opts[a + "ticks"], self._opts[a + "ticklabels"])))
        self._opts["_" + a + "ticks_given"] = list(ticks)
        self._opts[a + "ticks"] = vals
        self._ticks_view(a, vals)
        # (the formatter there was labels the new ticks first, as matplotlib's: new labels refused leave those)
        self._apply_tick_format(a)
        if labels is not None:
            self._set_ticklabels(a, labels, kw)
        self._share_ticks(a)

    def _share_ticks(self, a):
        # (the ticks set and their labels, those of every Axes sharing the axis, as matplotlib's shared locator and
        # formatter)
        for ax in self._group(a):
            for k in (a + "ticks", "_" + a + "ticks_given", "_" + a + "fmt", a + "ticklabels", a + "ticklabels_pos"):
                if k in self._opts:
                    ax._opts[k] = self._opts[k]
                else:
                    ax._opts.pop(k, None)

    def _set_ticklabels(self, a, labels, kw, minor=False):
        # (matplotlib's Axis.set_ticklabels: no labels, every one empty; with a fixed locator, a label for each of its
        # ticks by value (a count that differs is its ValueError); with the automatic one, by position, with its
        # warning)
        try:
            labels = [t.get_text() if hasattr(t, "get_text") else str(t) for t in labels]
        except TypeError:
            raise TypeError("labels=%r must be a sequence" % (labels,)) from None
        # (fontdict's properties over the keywords, as matplotlib's; checked before anything changes)
        if kw.get("fontdict") is not None:
            kw = {**kw, **kw["fontdict"]}
        from matplotlib.text import _weight_arg
        given, weight = _weight_arg(None, kw, update=False)
        fixed = self._opts.get("_" + a + "minor") if minor else self._opts.get(a + "ticks")
        if not labels:
            fmt = ("null",)
        elif fixed is not None:
            if len(fixed) != len(labels):
                raise ValueError("The number of FixedLocator locations (%d), usually from a call to set_ticks, does "
                                 "not match the number of labels (%d)." % (len(fixed), len(labels)))
            fmt = ("dict", dict(zip(fixed, labels)))
        else:
            import warnings
            warnings.warn("set_ticklabels() should only be used with a fixed number of ticks, i.e. after set_ticks() "
                          "or using a FixedLocator. Otherwise, ticks may be mislabeled.", UserWarning, stacklevel=4)
            fmt = ("pos", labels)
        if given:
            self._set_tick_weight(a, minor, weight)
        if minor:
            for ax in self._group(a):
                ax._opts["_" + a + "minorfmt"] = fmt
            # (the labels' rotation is this Axes' own, as matplotlib's tick labels)
            if kw.get("rotation") is not None:
                self._opts["_" + a + "minor_rotation"] = _rotation(kw["rotation"])
            return
        self._opts["_" + a + "fmt"] = fmt
        # (Text properties for the labels: rotation=45)
        if kw.get("rotation") is not None:
            self._opts[a + "tick_rotation"] = _rotation(kw["rotation"])
        self._apply_tick_format(a)
        self._share_ticks(a)

    def _apply_tick_format(self, a):
        # (the labels the formatter gives the ticks set; for the automatic ticks, by position, drawn and listed as
        # the locator places them)
        fmt = self._opts.get("_" + a + "fmt")
        if fmt is None:
            return
        pos = self._opts.get(a + "ticks")
        self._opts.pop(a + "ticklabels_pos", None)
        if pos is not None:
            self._opts[a + "ticklabels"] = _format_ticks(fmt, pos)
        else:
            self._opts.pop(a + "ticklabels", None)
            self._opts[a + "ticklabels_pos"] = list(fmt[1]) if fmt[0] == "pos" else []

    def _minor_ticks(self, a):
        """the minor ticks set, without those at a major tick (within 1e-5 of the view, on the scale), as
        matplotlib's get_minorticklocs, with their labels (by default none, on a log axis its LogFormatter's)"""
        # (the major locator, shared by the Axes sharing the axis, reads the view of the first of them first, as
        # matplotlib's get_minorticklocs, even with no minor ticks: Axes._settle)
        self._group(a)[0]._settle()
        minor = self._opts.get("_" + a + "minor")
        if not minor:
            return [], []
        major = [t._v for t in self._ticklabels(a)]
        lo, hi = self._xlim() if a == "x" else self._ylim()
        log = (self.get_xscale() if a == "x" else self.get_yscale()) == "log"
        keep = _minor_kept(minor, major, lo, hi, log)
        fmt = self._opts.get("_" + a + "minorfmt")
        if fmt is not None:
            return keep, _format_ticks(fmt, keep)
        if log:
            from _graphics import _mpl_log_format
            return keep, _mpl_log_format(keep, lo, hi)
        return keep, [""] * len(keep)

    def _ticks_view(self, a, ticks):
        # (the view widened, for every Axes sharing the axis)
        from matplotlib._axes_geometry import ticks_view
        ticks_view(self, a, ticks)
        self._sync(a)

    def set_xticklabels(self, labels, **kw):
        kw = dict(kw)
        self._set_ticklabels("x", labels, kw, minor=kw.pop("minor", False))

    def set_yticklabels(self, labels, **kw):
        kw = dict(kw)
        self._set_ticklabels("y", labels, kw, minor=kw.pop("minor", False))

    def _ticklabels(self, a):
        from matplotlib._axes_geometry import ticklabels
        return ticklabels(self, a)

    def get_xticklabels(self, minor=False, which=None):
        return self._which_ticklabels("x", minor, which)

    def get_yticklabels(self, minor=False, which=None):
        return self._which_ticklabels("y", minor, which)

    def _which_ticklabels(self, a, minor, which):
        # (the ticks updated first, as matplotlib's get_ticklabels: the shared locator reads the view of the first
        # Axes sharing the axis, then this one's view is read: Axes._settle)
        self._group(a)[0]._settle()
        self._settle()
        # (which, when given, 'major', 'minor' or 'both', over minor, as matplotlib's get_ticklabels)
        if which is not None:
            if which not in ("major", "minor", "both"):
                raise ValueError("%r is not a valid value for which. Supported values are 'major', 'minor', 'both'" % (which,))
            minor = which == "minor"
            if which == "both":
                return self._ticklabels(a) + self._minor_ticklabels(a)
        # (none when hidden, labelbottom=False, as matplotlib's)
        k = a + ("minor_labels" if minor else "tick_labels")
        if self._opts.get(k) is False and not self._opts.get("_" + k + "_other"):
            return []
        return self._minor_ticklabels(a) if minor else self._ticklabels(a)

    def _minor_ticklabels(self, a):
        from matplotlib._axes_geometry import TickText
        pos, labs = self._minor_ticks(a)
        rot = float(self._opts.get("_" + a + "minor_rotation") or 0)
        # (labeltop alone: the labels matplotlib lists are those above, at y=1)
        far = a == "x" and self._opts.get("xminor_labels") is False and bool(self._opts.get("_xminor_labels_other"))
        return [TickText(v, t, rot, a, far) for v, t in zip(pos, labs)]

    def grid(self, visible=None, which="major", axis="both", **kw):
        """Grid lines at the ticks: visible (switched when neither it nor a style is given), which= "major", "minor" or
        "both" ticks, axis= "x", "y" or "both", and the lines' style (color, linestyle, linewidth, alpha), kept for
        the next call, as matplotlib's."""
        from matplotlib import _grid
        _grid.grid(self, visible, which, axis, kw)

    def _legend_handles(self):
        """The artists a legend can show, in matplotlib's order: the axes'
        lines, patches and collections as they were added, then its
        containers (bar, barh, hist, errorbar, stem): [(primitive, label)],
        the label None where the artist has none."""
        children, containers = [], []
        for p in self._prims:
            role = p.options.get("legend_role", "child")
            if "_bar_artists" in p.__dict__:
                # (bars: each with a label of its own (hist's first, bar's label=[...]) an entry, then their container's)
                for r in p._bar_artists:
                    if r is not None and r._label != "_nolegend_":
                        children.append((_bars_mod()._bar_swatch(r), r._label))
                c = p.__dict__.get("_container")
                if c is not None and c._label != "_nolegend_":
                    containers.append((_bars_mod()._bars_swatch(c), c._label))
                continue
            # (a FancyArrowPatch's arrow, drawn as an annotation, is a patch here: option patch_label)
            arrow_patch = p.kind == "text" and p.options.get("patch_label") is not None
            if (p.kind in ("text", "arrow", "image") and not arrow_patch) or role == "none":
                continue
            label = p.options["patch_label"] if arrow_patch else p.options.get("label")
            # (an artist labelled '_nolegend_' left out, an errorbar's data line's until relabelled, as matplotlib's
            # _get_legend_handles skips it)
            if role in ("child", "both") and p.options.get("label_given") != "_nolegend_":
                children.append((p, label))
            if role in ("container", "both"):
                if hasattr(p, "_eb_has_bars"):
                    # (an errorbar's container: its own entry, apart from its data line's)
                    q = _eb_entry(p)
                    containers.append((q, q.options.get("label")))
                elif "stem_label" in p.options:
                    containers.append((p, p.options["stem_label"]))
                else:
                    containers.append((p, p.options.get("entry_label", label) if role == "container" else None))
        return children + containers

    def legend(self, *args, loc=None, **kw):
        """A legend of the labelled artists (labels starting with _ left out),
        or legend(labels), legend(handles, labels), legend(handles=...),
        as matplotlib's; its entries are those of the moment it is called,
        each artist as it is then.  fontsize= (points or a named size) or
        prop={'size': ...} sizes the entries, title_fontsize= or
        title_fontproperties={'size': ...} the title.  Returns the Legend
        (matplotlib.legend)."""
        handles, labels = kw.pop("handles", None), kw.pop("labels", None)
        if args and (handles is not None or labels is not None):
            raise TypeError("When passing handles and labels, they must both be passed positionally or both as keywords.")
        if len(args) == 1:
            labels = args[0]
        elif len(args) == 2:
            handles, labels = args
        elif len(args) > 2:
            raise TypeError("legend() takes from 0 to 2 positional arguments but %d were given" % len(args))
        if handles is not None:
            prims = [_handle_prim(h) for h in handles]
            given = labels is not None
            if labels is None:
                # (entry_label: an artist whose handle has a label of its own, a 3-D collection's)
                labels = [p.options.get("entry_label", p.options.get("label_given", p.options.get("label"))) for p in prims]
            else:
                # (read once, one label per handle, as matplotlib's zip(handles, labels): an iterator keeps the rest)
                labels = [s for _, s in zip(prims, labels)]
            entries = [(p, str(s)) for p, s in zip(prims, labels) if s is not None]
            # (the handles matplotlib's Legend draws: any but a '_' label given, an artist's own set and not '_')
            shown = [p for p, s in zip(prims, labels)
                     if not (isinstance(s, str) and s.startswith("_")) and (given or s)]
        elif labels is not None:
            labels = list(labels)  # (a string: its characters, as matplotlib's)
            if any(isinstance(s, (Line2D, _Artist)) or hasattr(s, "_face_default") for s in labels):
                raise TypeError("A single argument passed to legend() must be a list of labels, but found an Artist in there.")
            entries = [(p, str(s)) for (p, _), s in zip(self._legend_handles(), labels)]
            shown = [p for p, s in entries if not s.startswith("_")]
        else:
            entries = [(p, str(s)) for p, s in self._legend_handles() if s and not str(s).startswith("_")]
            shown = [p for p, _ in entries]
        anchor, pad, title = kw.pop("bbox_to_anchor", None), kw.pop("borderaxespad", None), kw.pop("title", None)
        fontsize, prop = kw.pop("fontsize", None), kw.pop("prop", None)
        # (the columns: ncols, or its old name ncol when ncols is left at 1, as matplotlib's; at least 1)
        ncols, ncol = kw.pop("ncols", 1), kw.pop("ncol", 1)
        ncols = ncol if ncols == 1 else ncols
        from numbers import Integral as _Integral
        given_ncols = ncols  # (kept as given, Legend._ncols: 2.0 stays 2.0, drawn as 2 columns)
        if isinstance(ncols, float) and ncols.is_integer():
            ncols = int(ncols)
        if not isinstance(ncols, _Integral) or isinstance(ncols, bool):
            raise NotImplementedError("legend(ncols=%r): a whole number of columns only, in sagebrush's matplotlib" % (ncols,))
        if ncols < 1:
            raise ValueError("number sections must be larger than 0.")
        title_fontsize, title_prop = kw.pop("title_fontsize", None), kw.pop("title_fontproperties", None)
        if title_fontsize is not None and title_prop is not None:
            raise ValueError("title_fontsize and title_fontproperties can't be specified at the same time. "
                             "Only use one of them. ")
        if prop is not None and not (isinstance(prop, dict) and set(prop) <= {"size", "weight"}):
            # (font properties other than the size and the weight: refused, rather than drawn without them)
            kw["prop" if not isinstance(prop, dict) else "prop " + ", ".join(sorted(set(prop) - {"size", "weight"}))] = prop
        if isinstance(prop, dict) and "weight" in prop:
            from matplotlib.text import _font_weight
            prop = {**prop, "weight": _font_weight(prop["weight"])}
        if kw:
            raise NotImplementedError("legend(): %s not supported by sagebrush's matplotlib" % ", ".join(sorted(kw)))
        # (everything checked before the Axes changes: a call refused leaves the legend there was, as matplotlib's)
        if anchor is not None:
            # (bbox_to_anchor: a point (x, y) or a box (x, y, width, height), in axes fractions)
            anchor = [float(v) for v in (anchor.bounds if hasattr(anchor, "bounds") else anchor)]
            if len(anchor) not in (2, 4):
                # (matplotlib's Bbox.from_bounds(x0, y0, width, height) of what was given)
                if len(anchor) > 4:
                    raise TypeError("Bbox.from_bounds() takes 4 positional arguments but %d were given" % len(anchor))
                miss = ["'%s'" % n for n in ("x0", "y0", "width", "height")[len(anchor):]]
                names = miss[0] if len(miss) == 1 else " and ".join(miss) if len(miss) == 2 else ", ".join(miss[:-1]) + ", and " + miss[-1]
                raise TypeError("Bbox.from_bounds() missing %d required positional argument%s: %s"
                                % (len(miss), "" if len(miss) == 1 else "s", names))
        if loc is None:
            # (none given: rcParams' legend.loc, "best" by default, as matplotlib's Legend; a figure's legend, which
            # can't be placed by the data, "upper right" for "best")
            loc = rcParams.get("legend.loc", "best")
            # (validated when set (matplotlib.rcParams): a name, a code (a bool one too, as matplotlib's) or a pair)
            if isinstance(loc, bool):
                loc = int(loc)
            if self.__dict__.get("_legend_figure") is not None and loc in ("best", 0):
                loc = "upper right"
        if loc is not None:
            loc = _legend_loc(loc)
        # (every value made before the Axes changes: a title whose str() fails leaves the legend there was)
        title = None if title is None else str(title)
        # (the entries' size as matplotlib's Legend takes it: prop's size over fontsize; a prop without one, and no
        # fontsize, rcParams["legend.fontsize"]; points or a name, at least 1)
        from matplotlib.text import _font_size
        if prop is not None:
            size = _font_size(prop["size"] if "size" in prop else rcParams.get("legend.fontsize", "medium"))
        else:
            size = _font_size(fontsize if fontsize is not None else rcParams.get("legend.fontsize", "medium"))
        pad = None if pad is None else float(pad) * size * PT  # (in font sizes: the legend's own)
        # (the title's size, as matplotlib's Legend takes it: title_fontproperties' size, title_fontsize, else
        # rcParams["legend.title_fontsize"] (None: rcParams["font.size"]))
        from matplotlib.legend import _title_size
        default = rcParams.get("legend.title_fontsize")
        tsize = _title_size(title_prop, default) if title_prop is not None else \
            _font_size(title_fontsize if title_fontsize is not None else default)
        # (an entry its handler can't draw, a 3-D wireframe with no color or width: the error matplotlib's raises,
        # once every argument is checked, as its Legend makes the entries' handles)
        for p in shown:
            e = getattr(p, "_legend_error", None)
            if e is not None:
                raise type(e)(*e.args)
        # (each artist as it is now: its swatch doesn't follow later changes, as matplotlib's handles are copies)
        if isinstance(title_prop, dict) and "weight" in title_prop:
            from matplotlib.text import _font_weight
            title_prop = {**title_prop, "weight": _font_weight(title_prop["weight"])}
        from matplotlib.legend import Legend
        leg = Legend._make(self, [(_snapshot(p), s) for p, s in entries], title, loc,
                           None if anchor is None else tuple(anchor), pad, size, tsize)
        leg._ncols = given_ncols
        for given, texts in ((prop, leg._texts), (title_prop, [leg._title_text])):
            if isinstance(given, dict) and "weight" in given:
                for t in texts:
                    t._weight = given["weight"]
        self.__dict__["_legend_obj"] = leg
        return leg

    def get_legend(self):
        """The Legend legend() made, or None."""
        return self.__dict__.get("_legend_obj")

    def twinx(self, axes_class=None, *, delta_zorder=0.0, **kwargs):
        """Axes in this one's box sharing its x axis, their own y axis on the right, as matplotlib's."""
        if axes_class is not None or delta_zorder or kwargs:
            given = (["axes_class"] if axes_class is not None else []) + (["delta_zorder"] if delta_zorder else []) + sorted(kwargs)
            raise NotImplementedError("twinx(): %s not supported by sagebrush's matplotlib" % ", ".join(given))
        if getattr(self, "name", None) == "3d" or getattr(self, "_cb_of", None) is not None:
            raise NotImplementedError("twinx of a 3-D or colorbar Axes is not supported by sagebrush's matplotlib")
        tw = Axes(self.figure, _Cell(self._rect))
        # (drawn in the host's plot area, the adjustable of both 'datalim', as matplotlib's)
        for a in ("_grid", "_bounds", "_spec", "_spec_box", "_subplot_at"):
            if getattr(self, a, None) is not None:
                setattr(tw, a, getattr(self, a))
        if self._opts.get("exact"):
            tw._opts["exact"] = self._opts["exact"]
        tw._twin_host = self
        # (its place and options, which plt.subplot compares; and the twins, one list for all of them)
        tw._projection_init = (Axes, {"sharex": self})
        group = self.__dict__.setdefault("_twin_group", [self])
        group.append(tw)
        tw._twin_group = group
        tw.zorder = self.zorder + 0.0 or 0  # (drawn over its host, whose zorder it takes, as matplotlib's)
        self.figure.axes.append(tw)
        tw._share("x", self)
        for ax in (self, tw):
            ax._opts["_adjustable"] = "datalim"
        if not self.get_in_layout():
            # (one placed itself: matplotlib gives the twin its place, for which it applies its aspect now)
            self.get_position()
        return tw

    def set_aspect(self, aspect, **kw):
        """'auto', 'equal' or a number; adjustable= 'box' (the default) or 'datalim'; anchor= as set_anchor."""
        from matplotlib._axes_geometry import set_aspect
        set_aspect(self, aspect, kw.get("adjustable"))
        if kw.get("anchor") is not None:
            self.set_anchor(kw["anchor"])

    def get_aspect(self):
        return self._opts.get("aspect_ratio", "auto")

    def set_adjustable(self, adjustable, share=False):
        from matplotlib._axes_geometry import set_adjustable
        set_adjustable(self, adjustable)

    def get_adjustable(self):
        return self._opts.get("_adjustable", "box")

    def autoscale(self, enable=True, axis="both", tight=None):
        from matplotlib._axes_geometry import autoscale
        autoscale(self, enable, axis, tight)

    def set_axis_off(self):
        """matplotlib's Axes.set_axis_off (axis('off')): the axis lines, ticks, tick and axis labels and the frame
        hidden; what is plotted and the title still drawn."""
        self._opts["_axison"] = False  # (axison, as matplotlib's, whatever a pie hid itself)
        if self._opts.get("axes", True) is not False or (self._opts.get("_frame_off") and not self._opts.get("_axis_off")):
            self._opts["axes"], self._opts["_axis_off"] = False, True

    def set_axis_on(self):
        """matplotlib's Axes.set_axis_on (axis('on')): what set_axis_off hid shown again; a pie's own hidden ticks
        and frame stay hidden, as matplotlib's."""
        self._opts.pop("_axison", None)
        if self._opts.pop("_axis_off", False) and not self._opts.get("_frame_off"):
            self._opts.pop("axes", None)

    _axis_names = ("x", "y")

    def axis(self, arg=None, /, *, emit=True, **kwargs):
        """matplotlib's Axes.axis: the limits (xmin, xmax, ymin, ymax), returned after any change: a list of four,
        xmin= xmax= ymin= ymax=, a bool or 'on'/'off' (the decorations shown or hidden), or 'equal', 'tight',
        'scaled', 'auto', 'image', 'square' (each autoscaling again first; 'tight', 'scaled', 'image' and 'square'
        then keep the limits as they are); emit= passed on to set_xlim and set_ylim.
        Ported from Matplotlib 3.11.1's _AxesBase.axis (matplotlib License), its options and messages."""
        if isinstance(arg, (str, bool)):
            arg = {True: "on", False: "off"}.get(arg, arg) if isinstance(arg, bool) else arg.lower()
            if arg == "on":
                self.set_axis_on()
            elif arg == "off":
                self.set_axis_off()
            elif arg in ("auto", "tight") and len(self._axis_names) == 3:
                self._axis3_auto(arg == "tight")  # (a 3-D Axes' own autoscaling, its three axes)
            elif arg in ("equal", "tight", "scaled", "auto", "image", "square"):
                from matplotlib._axes_geometry import set_aspect
                self.autoscale(True)
                set_aspect(self, "auto")
                if arg == "equal":
                    set_aspect(self, "equal", "datalim")
                elif arg in ("scaled", "image", "tight"):
                    # (the limits kept as they are now, this Axes' autoscaling alone off, as matplotlib's
                    # set_autoscale_on(False): an Axes sharing them still autoscales them, unless this one reads
                    # them first)
                    if arg != "tight":
                        set_aspect(self, "equal", "box")
                    # (autoscaled now, as matplotlib's autoscale_view here, then off)
                    self._xlim()
                    self.autoscale(False)
                elif arg == "square":
                    # (square limits set, for every Axes sharing them, as matplotlib's set_xlim; emit= passed on)
                    set_aspect(self, "equal", "box")
                    (x0, x1), (y0, y1) = self._xlim(), self._ylim()
                    edge = max(x1 - x0, y1 - y0)
                    self.set_xlim(x0, x0 + edge, emit=emit, auto=False)
                    self.set_ylim(y0, y0 + edge, emit=emit, auto=False)
            else:
                raise ValueError("Unrecognized string %r to axis; try 'on' or 'off'" % (arg,))
        else:
            # (the Axes' axes, as matplotlib's _axis_names: x, y and z on a 3-D Axes)
            names = self._axis_names
            if arg is not None:
                if len(arg) != 2 * len(names):
                    raise TypeError("The first argument to axis() must be an iterable of the form [%s]"
                                    % ", ".join("%smin, %smax" % (a, a) for a in names))
                limits = {a: tuple(arg[2 * i:2 * i + 2]) for i, a in enumerate(names)}
            else:
                limits = {a: (kwargs.pop(a + "min", None), kwargs.pop(a + "max", None)) for a in names}
            # (a text limit refused by set_ylim after set_xlim took its limits: every Axes sharing either axis put
            # back as it was, so the refusal changes neither axis; set_xlim and set_ylim themselves are called, as
            # matplotlib's, so a subclass's own may convert such limits)
            saved = [(ax, dict(ax.__dict__), dict(ax._opts)) for ax in {id(ax): ax for a in ("x", "y")
                                                                        for ax in self._group(a)}.values()]
            try:
                for a, (lo, hi) in limits.items():
                    # (a limit given turns that axis's autoscaling off, as matplotlib's; none given leaves the axis
                    # as it is, autoscaling on with the Axes sharing it)
                    if lo is not None or hi is not None:
                        getattr(self, "set_%slim" % a)(lo, hi, emit=emit, auto=False)
            except NotImplementedError:
                for ax, d, o in saved:
                    ax.__dict__.clear()
                    ax.__dict__.update(d)
                    ax._opts.clear()
                    ax._opts.update(o)
                raise
        if kwargs:
            raise TypeError("axis() got an unexpected keyword argument %r" % next(iter(kwargs)))
        if len(self._axis_names) == 3:
            # (a 3-D Axes' six limits, numpy floats as Matplotlib's 3-D getters give them)
            import numpy as np
            return tuple(np.float64(v) for a in self._axis_names for v in getattr(self, "get_%slim" % a)())
        # (four values whatever the getters return, as matplotlib's: a getter overridden to return a tuple subclass
        # with its own + still gives (xmin, xmax, ymin, ymax))
        return (*self.get_xlim(), *self.get_ylim())

    # (matplotlib's signature, arg and self positional-only and emit keyword-only, and the class that defines it
    # named, so Python's own arity errors and inspect.signature read as matplotlib's)
    axis.__qualname__ = "_AxesBase.axis"

    # ---------------------------------------------------------------- an Artist's properties
    zorder = 0

    # (kept as given, as matplotlib's: they change nothing in a figure Sagebrush draws, but visible and animated,
    # Figure._shown)
    def get_gid(self):
        """The Axes' group id, a name of the program's own."""
        return self.__dict__.get("_artist_gid")

    def set_gid(self, gid):
        """Set: the Axes' group id, a name of the program's own."""
        self._artist_gid = gid

    def get_url(self):
        """The Axes' link."""
        return self.__dict__.get("_artist_url")

    def set_url(self, url):
        """Set: the Axes' link."""
        self._artist_url = url

    def get_picker(self):
        """What picks the Axes with a mouse, where a figure is interactive."""
        return self.__dict__.get("_artist_picker")

    def set_picker(self, picker):
        """Set: what picks the Axes with a mouse, where a figure is interactive."""
        self._artist_picker = picker

    def get_snap(self):
        """Whether the Axes is drawn on whole pixels."""
        return self.__dict__.get("_artist_snap")

    def set_snap(self, snap):
        """Set: whether the Axes is drawn on whole pixels."""
        self._artist_snap = snap

    def get_in_layout(self):
        """Whether a layout makes room for the Axes (False once set_position places it)."""
        return self.__dict__.get("_artist_in_layout", True)

    def set_in_layout(self, in_layout):
        """Set: whether a layout makes room for the Axes (False once set_position places it)."""
        self._artist_in_layout = in_layout

    def get_rasterized(self):
        """Whether the Axes is a picture in a vector file."""
        return self.__dict__.get("_artist_rasterized", False)

    def set_rasterized(self, rasterized):
        """Set: whether the Axes is a picture in a vector file."""
        self._artist_rasterized = rasterized

    def get_clip_on(self):
        """Whether the Axes itself is clipped."""
        return self.__dict__.get("_artist_clip_on", True)

    def set_clip_on(self, b):
        """Set: whether the Axes itself is clipped."""
        self._artist_clip_on = b

    def get_navigate(self):
        """Whether the Axes pans and zooms, where a figure is interactive."""
        return self.__dict__.get("_artist_navigate", True)

    def set_navigate(self, b):
        """Set: whether the Axes pans and zooms, where a figure is interactive."""
        self._artist_navigate = b

    def get_forward_navigation_events(self):
        """Whether the Axes below pan and zoom with this one, where a figure is interactive."""
        return self.__dict__.get("_artist_forward_navigation_events", "auto")

    def set_forward_navigation_events(self, forward):
        """Set: whether the Axes below pan and zoom with this one, where a figure is interactive."""
        self._artist_forward_navigation_events = forward

    def get_visible(self):
        """Whether the Axes is drawn."""
        return self.__dict__.get("_artist_visible", True)

    def set_visible(self, b):
        """Set: whether the Axes is drawn."""
        self._artist_visible = b

    def get_animated(self):
        """Whether the Axes is left to an animation: not drawn with the figure."""
        return self.__dict__.get("_artist_animated", False)

    def set_animated(self, b):
        """Set: whether the Axes is left to an animation: not drawn with the figure."""
        self._artist_animated = b

    def get_rasterization_zorder(self):
        """The zorder below which a vector file holds a picture, or None."""
        return self.__dict__.get("_artist_rasterization_zorder")

    def set_rasterization_zorder(self, z):
        """Set: the zorder below which a vector file holds a picture, or None."""
        self._artist_rasterization_zorder = z

    # (what would change the drawing in a way Sagebrush doesn't draw: the default taken, another value refused by name)
    def _refuse(self, name, value):
        if value is not None and not (name == "path_effects" and isinstance(value, (list, tuple)) and not value):
            raise NotImplementedError("Axes.set_%s(%r) is not in Sagebrush's matplotlib yet" % (name, value))

    def get_agg_filter(self):
        """A filter of the drawn pixels (None: Sagebrush applies none)."""
        return None

    def set_agg_filter(self, filter_func):
        """Set: a filter of the drawn pixels (None: Sagebrush applies none)."""
        self._refuse("agg_filter", filter_func)

    def get_axes_locator(self):
        """A function placing the Axes (None: Sagebrush calls none)."""
        return None

    def set_axes_locator(self, locator):
        """Set: a function placing the Axes (None: Sagebrush calls none)."""
        self._refuse("axes_locator", locator)

    def get_clip_box(self):
        """The box the Axes is clipped to (None)."""
        return None

    def set_clip_box(self, clipbox):
        """Set: the box the Axes is clipped to (None)."""
        self._refuse("clip_box", clipbox)

    def get_clip_path(self):
        """The path the Axes is clipped to (None)."""
        return None

    def set_clip_path(self, path, transform=None):
        """Set: the path the Axes is clipped to (None)."""
        self._refuse("clip_path", path)

    def get_path_effects(self):
        """The effects the Axes is drawn with (none)."""
        return self.__dict__.get("_artist_path_effects", [])

    def set_path_effects(self, path_effects):
        """Set: the effects the Axes is drawn with (none)."""
        self._refuse("path_effects", path_effects)
        self._artist_path_effects = path_effects

    def get_sketch_params(self):
        """The hand-drawn look of the Axes (None)."""
        return None

    def set_sketch_params(self, scale=None, length=None, randomness=None):
        """Set: the hand-drawn look of the Axes (None)."""
        self._refuse("sketch_params", scale)

    def set_transform(self, t):
        """Set: the Axes' transform (None: its own)."""
        self._refuse("transform", t)

    def get_label(self):
        """The Axes' label ('' when it has none)."""
        return self.__dict__.get("_artist_label", "")

    def set_label(self, s):
        """The Axes' label, as text."""
        # (the Axes' own label, an Artist's: '' none, str() of anything else, as matplotlib's)
        self._artist_label = None if s is None else str(s)

    def get_alpha(self):
        """The Axes' alpha, or None."""
        return self.__dict__.get("_artist_alpha")

    def set_alpha(self, alpha):
        """The Axes' alpha, from 0 to 1, or None; nothing is drawn with it."""
        from matplotlib._axes_props import set_alpha
        return set_alpha(self, alpha)

    def get_mouseover(self):
        """Whether the Axes answers the mouse over it, where a figure is interactive."""
        return self.__dict__.get("_artist_mouseover", False)

    def set_mouseover(self, mouseover):
        """Whether the Axes answers the mouse over it, where a figure is interactive."""
        self._artist_mouseover = bool(mouseover)

    def get_zorder(self):
        """The Axes' place in the order a figure draws its Axes in."""
        return self.zorder

    def set_zorder(self, level):
        """The Axes' place in the order a figure draws its Axes in: a higher one over a lower."""
        self.zorder = type(self).zorder if level is None else level

    def set_figure(self, fig):
        """The Axes' figure: the one it is in, no other."""
        if fig is not self.figure:
            raise RuntimeError("Can not put single artist in more than one figure")

    def get_anchor(self):
        """Where an Axes with a fixed aspect is in its place: 'C', 'SW', ... or an (x, y) of fractions."""
        return self.__dict__.get("_anchor", "C")

    def set_anchor(self, anchor, share=False):
        """Where an Axes with a fixed aspect is in its place: 'C', 'SW', ... or an (x, y) of fractions."""
        from matplotlib._axes_props import set_anchor
        return set_anchor(self, anchor, share)

    def _anchor_xy(self):
        # (None: centered, as an Axes given no anchor is)
        a = self.__dict__.get("_anchor", "C")
        return None if a == "C" else _ANCHORS[a] if isinstance(a, str) else tuple(float(v) for v in a)

    def get_box_aspect(self):
        """The height of the Axes' box over its width set_box_aspect fixed, or None."""
        return self.__dict__.get("_box_aspect")

    def set_box_aspect(self, aspect=None):
        """The Axes' box as high as aspect times its width, whatever its limits are; None: the box it is given."""
        from matplotlib._axes_props import set_box_aspect
        return set_box_aspect(self, aspect)

    def _twins(self):
        """this Axes and those twinx put in its box, in the order made (matplotlib's _twinned_axes)"""
        return self.__dict__.get("_twin_group") or [self]

    def _check_twins(self):
        # (drawn in one box here: twins whose own box aspects or anchors put them in different ones are refused)
        group = self._twins()
        if len(group) > 1 and any(ax.__dict__.get("_box_aspect") is not None for ax in group) and \
                len({(ax.__dict__.get("_box_aspect"), ax._anchor_xy()) for ax in group}) > 1:
            raise NotImplementedError("twinned Axes with different box aspects or anchors are not in Sagebrush's "
                                      "matplotlib yet: set them once twinx has made the twin, on each")

    def _has_patch(self):
        """whether the Axes' background is drawn: of twinned Axes, the lowest one's only, as matplotlib's"""
        group = self._twins()
        return bool(self._framed()) and (len(group) < 2 or min(group, key=lambda ax: ax.zorder) is self)

    def _framed(self):
        return self.__dict__.get("_frameon", True)

    def get_frame_on(self):
        """Whether the Axes' background and frame are drawn (False for a pie's Axes)."""
        return self._framed()

    def set_frame_on(self, b):
        """Whether the Axes' background and frame are drawn; its ticks and labels are either way."""
        from matplotlib._axes_props import set_frame_on
        return set_frame_on(self, b)

    def get_axisbelow(self):
        """Whether the ticks and grid are drawn below what is plotted: True, False, or 'line' (below the lines)."""
        return self._axisbelow

    def set_axisbelow(self, b):
        """Whether the ticks and grid are drawn below what is plotted: True, False, or 'line' (below the lines)."""
        from matplotlib._axes_props import set_axisbelow
        return set_axisbelow(self, b)

    def set_prop_cycle(self, *args, **kwargs):
        """The colors the next plots take: a cycler (cycler(color=[...])), ('color', [...]) or color=[...]; None
        rcParams' again."""
        if args and kwargs:
            raise TypeError("Cannot supply both positional and keyword arguments to this method.")
        from matplotlib._axes_props import _prop_cycle as cycle
        self._put_cycle(None if len(args) == 1 and args[0] is None else cycle(args, kwargs))

    def _put_cycle(self, colors):
        # (None: rcParams' now)
        for k in ("_cycle", "_cycle_specs"):
            self._style.pop(k, None)
        if colors is None:
            self._style.update({k: v for k, v in _axes_style().items() if k in ("_cycle", "_cycle_specs")})
        else:
            self._style["_cycle"], self._style["_cycle_specs"] = [to_color(c) for c in colors], list(colors)
        self._ci = self._pi = 0

    # (autoscaling as matplotlib's: data, a margin or a flag set only ask for it; the view stays the last one read
    # until the next read, which autoscales the axes whose flag is on then)
    def _view_now(self, a):
        """the a axis' view, without counting as a read of it"""
        o = self._opts
        if not self._prims and len(self._group(a)) < 2 and o.get(a + "scale", "linear") == "linear" and \
                not any(o.get(k) is not None for k in (a + "min", a + "max", "_" + a + "view")) and not o.get(a + "invert"):
            return (0.0, 1.0)
        _PEEK[0] += 1
        try:
            r = self._panel().ranges(500, 400)
        finally:
            _PEEK[0] -= 1
        return (r[0], r[1]) if a == "x" else (r[2], r[3])

    def _read_others(self, a):
        # (limits given to the Axes sharing the a axis: each reads its view, its other axis' too, as matplotlib's)
        for g in self._group(a):
            if g is not self:
                g._settle("y" if a == "x" else "x")

    def _keep_view(self, a):
        """before the first request to autoscale the a axis since its view was read: that view kept"""
        if not self._pending(a):
            for g in self._group(a):
                g.__dict__["_viewat_" + a] = g._view_now(a)

    def _set_autoscale(self, a, on):
        from matplotlib._axes_props import _set_autoscale
        return _set_autoscale(self, a, on)

    def set_autoscalex_on(self, b):
        """Whether the x axis autoscales, its limits left as they are."""
        self._set_autoscale("x", b)

    def set_autoscaley_on(self, b):
        """Whether the y axis autoscales, its limits left as they are."""
        self._set_autoscale("y", b)

    def set_autoscale_on(self, b):
        """Whether the axes autoscale, their limits left as they are."""
        for a in self._axis_names:
            self._set_autoscale(a, b)

    def _set_margin(self, a, m):
        from matplotlib._axes_props import _set_margin
        return _set_margin(self, a, m)

    def set_xmargin(self, m):
        """The room autoscaling leaves on each side of the data, as a fraction of its width."""
        self._set_margin("x", m)

    def set_ymargin(self, m):
        """The room autoscaling leaves above and below the data, as a fraction of its height."""
        self._set_margin("y", m)

    def _get_margin(self, a):
        m = self._opts.get(a + "margin")
        return self._opts.get("margins", 0.05) if m is None else m

    def get_xmargin(self):
        """The room autoscaling leaves on each side of the data, as a fraction of its width."""
        return self._get_margin("x")

    def get_ymargin(self):
        """The room autoscaling leaves above and below the data, as a fraction of its height."""
        return self._get_margin("y")

    def get_xbound(self):
        """The x limits, the lower first whatever the axis' direction."""
        return tuple(sorted(self.get_xlim()))

    def get_ybound(self):
        """The y limits, the lower first whatever the axis' direction."""
        return tuple(sorted(self.get_ylim()))

    def _set_bound(self, a, lower, upper):
        from matplotlib._axes_props import _set_bound
        return _set_bound(self, a, lower, upper)

    def set_xbound(self, lower=None, upper=None):
        """The x limits by their lower and upper values, the axis' direction and autoscaling kept."""
        self._set_bound("x", lower, upper)

    def set_ybound(self, lower=None, upper=None):
        """The y limits by their lower and upper values, the axis' direction and autoscaling kept."""
        self._set_bound("y", lower, upper)

    def _is_inverted(self, a):
        lo, hi = getattr(self, "get_%slim" % a)()
        return bool(hi < lo)

    def get_xinverted(self):
        """Whether the x axis runs from right to left."""
        return self._is_inverted("x")

    def get_yinverted(self):
        """Whether the y axis runs from top to bottom."""
        return self._is_inverted("y")

    def set_xinverted(self, inverted):
        """Whether the x axis runs from right to left."""
        if bool(inverted) != self._is_inverted("x"):
            self._invert("x")

    def set_yinverted(self, inverted):
        """Whether the y axis runs from top to bottom."""
        if bool(inverted) != self._is_inverted("y"):
            self._invert("y")

    def set(self, **kw):
        for k, v in kw.items():
            f = getattr(self, "set_" + k, None)
            if not callable(f):
                if "set_" + k in _names.AXES and not hasattr(type(self), "set_" + k):
                    raise NotImplementedError("Axes.set_%s is not in Sagebrush's matplotlib yet" % k)
                raise AttributeError("%s.set() got an unexpected keyword argument %r" % (type(self).__name__, k), name=k)
            f(v)

    def cla(self):
        # (the views of the log Axes sharing an axis with this one, if it is the one the others joined, as they are
        # before its data goes: matplotlib's cla sets (0, 1) on them, keeping a log one's left limit)
        before = {}
        for a in ("x", "y"):
            group = self._group(a)
            if len(group) > 1 and self._share_lead[a] is None:
                before[a] = {id(ax): (ax._xlim() if a == "x" else ax._ylim()) for ax in group
                             if ax is not self and ax._opts.get(a + "scale") == "log"}
        # (the adjustable and the aspect kept, as matplotlib's; its patches in no Axes any more)
        for p in self._prims:
            if p.__dict__.get("_patch") is not None:
                p._patch.axes = None
            for r in p.__dict__.get("_bar_artists", ()):
                if r is not None:
                    r.axes = r._bar = None  # (cleared: no longer drawn, as matplotlib's cla removes its artists)
        self._containers = []
        self.__dict__.pop("_unstuck", None)
        self._prims, self._lcx = [], 0
        self._put_cycle(None)  # (rcParams' colors, as matplotlib's clear)
        self._projection_init = None  # (plt.subplot with keywords makes a new Axes, as matplotlib's)
        for a in ("x", "y"):
            if len(self._group(a)) < 2:
                self._mark_read_axis(a)  # (nothing left to autoscale to)
                self.__dict__.pop("_viewat_" + a, None)
        for a in self.__dict__.pop("_live_artists", ()):
            a._prim, a.axes = None, None  # (cleared: no longer drawn, as matplotlib's cla removes its artists)
        # (a pie's frame stays off (_frameon, which matplotlib's cla keeps); the ticks are drawn again)
        self._opts = {k: v for k, v in self._opts.items() if k in ("_adjustable", "aspect_ratio", "fit_aspect", "exact")}
        _rc_margins(self._opts)
        self._label_fs, self._label_fw = _label_font_now(), rcParams["axes.labelweight"]
        self._style["_tick_weight"] = _rc_weights()
        self._reset_label_texts()
        self.__dict__.pop("_legend_obj", None)
        # (a shared axis keeps its sharing, as matplotlib's: an Axes that
        # joined another takes that one's view again; the one the others
        # joined puts the view of them all back to (0, 1), autoscaled again
        # with the next data any of them is given)
        for a in ("x", "y"):
            group = self._group(a)
            if len(group) < 2:
                continue
            group[0].__dict__["_ticks_of_" + a] = self
            # (the ticks set, major and minor, cleared for all of them: matplotlib's shared locators and formatters
            # made again)
            for ax in group:
                for k in (a + "ticks", "_" + a + "ticks_given", "_" + a + "fmt", a + "ticklabels", a + "ticklabels_pos",
                          "_" + a + "minor", "_" + a + "minorfmt"):
                    ax._opts.pop(k, None)
            lead = self._share_lead[a]
            if lead is not None:
                lead._settle()  # (its limits read, to be taken again)
                lead._sync(a)
                self._take_fixed(a, lead)
            else:
                self._read_others(a)
                # (and all of them autoscale again, as matplotlib's cla of the Axes the others joined: its limits
                # (0, 1) set on each, auto=True. One still log ignores the 0, with matplotlib's warning (each), and
                # keeps its view's left limit; then equal limits warn (each) and are widened by the major locator
                # they share, the cleared Axes' linear one, 5% each way; the direction as the limits give it)
                import warnings
                logs = before.get(a, {})
                for ax in group:
                    for k in (a + "min", a + "max", a + "invert", "_" + a + "fixed", "_" + a + "off"):
                        ax._opts.pop(k, None)
                    v0, v1 = 0.0, 1.0
                    if id(ax) in logs:
                        warnings.warn("Attempt to set non-positive %slim on a log-scaled axis will be ignored." % a,
                                      UserWarning, stacklevel=2)
                        v0 = logs[id(ax)][0]
                        if v0 == v1:
                            warnings.warn("Attempting to set identical low and high %slims makes transformation "
                                          "singular; automatically expanding." % a, UserWarning, stacklevel=2)
                            v0, v1 = v0 - 0.05 * abs(v0), v1 + 0.05 * abs(v1)
                    # (its direction as the limits give it, decreasing too: this view's (view_rev), until an Axes of
                    # the group reads a view autoscaled again, whose direction they all then take, as matplotlib's)
                    if v0 > v1:
                        ax._opts["_" + a + "view_rev"] = True
                    ax._opts["_" + a + "view"] = (min(v0, v1), max(v0, v1))
        # (pyplot's current image goes with the axes it was in)
        if getattr(getattr(self.figure, "_gci", None), "_ax", None) is self:
            self.figure._gci = None

    clear = cla

    def _aspect_box(self):
        """the box the ticks are chosen for, matplotlib's active position: the one the aspect left when it was last
        applied (the figure drawn, or get_position), the whole one before, or once the Axes is placed anew"""
        from matplotlib._axes_geometry import position
        whole = position(self, True)
        kept = self.__dict__.get("_active_box")
        return kept[0] if kept is not None and kept[1].bounds == whole.bounds else whole

    def _tick_bins(self):
        """How many tick intervals matplotlib's AutoLocator allows on each axis
        (Axis.get_tick_space, at most 9): the axis length in points over 3
        tick labels' size (x) or 2 (y).  The length and the size are those of the
        locator's axis (_tick_owner), not of another Axes sharing it."""
        bins = {}
        for i, a in enumerate(("x", "y")):
            own = self._tick_owner(a)
            bins[a] = min(9, max(1, int(math.floor(own._tick_lengths()[i] / (own._tick_size(a) * (3 - i))))))
        return bins

    def _tick_size(self, a):
        """the font size in points the tick space of the a axis goes by, matplotlib's Axis._get_tick_label_size:
        tick_params' (not one given to the labels themselves, as xticks(fontsize=) does), or rcParams' as it is now"""
        size = self._opts.get("_" + a + "tick_space_size")
        return (_rc_size(a + "tick.labelsize", "medium") if size is None else size) / PT

    def _tick_lengths(self):
        """the lengths in points of these axes, x and y, in matplotlib's
        layout: on a grid, the figure's subplot parameters (rcParams' when it
        was made, or those subplots_adjust or tight_layout set)."""
        W, H = self.figure._size
        _, _, w, h = self._rect
        if getattr(self, "_cb_exact", False):
            # (a colorbar placed by its geometry: its length there now, after its box aspect (a short bar's few ticks),
            # the subplot parameters as they are when drawn)
            b = self.get_position()
            w, h = b.width, b.height
        grid = getattr(self, "_grid", None)
        from matplotlib._axes_geometry import _uses_grid
        if getattr(self, "_cb_of", None) is None and (self.__dict__.get("_active_box") is not None or (
                getattr(self.figure, "_subplotpars", None) is not None and not getattr(self, "_cbs", None) and _uses_grid(self))):
            # (an aspect applied, or subplots_adjust's subplot parameters: these axes' own size, as _placed puts them;
            # signed: a box of negative width, as negative spacing gives, leaves one tick interval, as matplotlib's)
            bb = self._aspect_box()
            w, h, grid = bb.x1 - bb.x0, bb.y1 - bb.y0, None
        if grid is not None and not self._opts.get("exact"):
            from matplotlib._axes_geometry import subplot_params
            sp = subplot_params(self.figure)
            nr, nc = grid
            w *= nc * (sp["right"] - sp["left"]) / (nc + sp["wspace"] * (nc - 1))
            h *= nr * (sp["top"] - sp["bottom"]) / (nr + sp["hspace"] * (nr - 1))
        return w * W * 72, h * H * 72

    def get_xticks(self, *, minor=False):
        """The tick positions: those set, or the locator's (also just outside
        the limits, as matplotlib's); minor=True the minor ones set"""
        if minor:
            import numpy as np
            return np.array(self._minor_ticks("x")[0], dtype=float)
        return self._ticks("x")

    def get_yticks(self, *, minor=False):
        if minor:
            import numpy as np
            return np.array(self._minor_ticks("y")[0], dtype=float)
        return self._ticks("y")

    def _ticks(self, axis):
        import numpy as np
        if self._opts.get(axis + "ticks") is not None:
            return np.array(self._opts[axis + "ticks"], dtype=float)
        # (the locator, shared by the Axes sharing the axis, reads the view of the first of them, as matplotlib's)
        self._group(axis)[0]._settle()
        p = self._panel()
        if p.options.get(axis + "scale") == "log":
            # (matplotlib's LogLocator, base 10, major ticks: its tick_values, ported from matplotlib (NOTICE.md), with
            # the axis's tick space as its get_tick_space estimates it)
            r = p.ranges(500, 400)
            lo, hi = sorted((r[0], r[1]) if axis == "x" else (r[2], r[3]))
            if lo > 0 and math.isfinite(hi):
                from matplotlib._axes_geometry import _tick_space
                n_request = _tick_space(self, axis)
                efmin, efmax = math.log10(lo), math.log10(hi)
                emin, emax = math.ceil(efmin), math.floor(efmax)
                n_avail = emax - emin + 1
                stride = n_avail // (n_request + 1) + 1
                nr = math.ceil(n_avail / stride)
                if nr <= n_request:
                    n_request = nr
                if n_request == 0:
                    decades = [emin - 1, emax + 1]
                elif n_request == 1:
                    mid = round((efmin + efmax) / 2)
                    stride = max(mid - (emin - 1), (emax + 1) - mid)
                    decades = [mid - stride, mid, mid + stride]
                else:
                    stride = (n_avail - 1) // (n_request - 1)
                    if stride < n_avail / n_request:
                        stride = n_avail // n_request
                    olo = max(n_avail - stride * n_request, 0)
                    ohi = min(n_avail - stride * (n_request - 1), stride)
                    offset = (-emin) % stride
                    if not olo <= offset < ohi:
                        offset = olo
                    decades = builtin_range(emin + offset - stride, emax + stride + 1, stride)

                def power(e):
                    # (past the doubles inf, with numpy's overflow warning)
                    try:
                        return 10.0 ** e
                    except OverflowError:
                        import warnings
                        warnings.warn("overflow encountered in power", RuntimeWarning, stacklevel=4)
                        return math.inf
                return np.array([power(e) for e in decades])
            raise NotImplementedError("get_%sticks of a log axis is not supported by sagebrush's matplotlib" % axis)
        r = p.ranges(500, 400)
        lo, hi = (r[0], r[1]) if axis == "x" else (r[2], r[3])
        return np.array(mpl_ticks(lo, hi, p.options["tick_bins"][axis]))

    def _pie_ticks(self):
        # (a pie's Axes, not turned off, with ticks or an axis label set since: matplotlib draws them (its frame
        # still off); set_axis_off hides them and set_axis_on shows them again, #17038)
        o = self._opts
        return bool(o.get("_frame_off") and not o.get("_axis_off")
                    and (any(o.get(k) for k in ("xticks", "yticks", "_xminor", "_yminor"))
                         or self._label_drawn("x") or self._label_drawn("y")))

    def _panel(self):
        if not _PEEK[0]:
            self._stale("x")  # (drawn: the pending autoscale taken, as matplotlib's draw does)
            self._stale("y")
        o = {k: v for k, v in self._opts.items() if not k.startswith("_")}
        for a in ("x", "y"):
            if o.get(a + "label") and not self._label_drawn(a):
                o[a + "label"] = ""  # (visible=False or alpha=0: not drawn, nor given room)
        # matplotlib's text: sizes from rc as it was when the Axes was made
        # (10 pt ticks and labels, a 12 pt title), titles not bold
        for k, v in self._style["_sizes"].items():
            o.setdefault(k, v)
        if self._title_bold():
            o["title_weight"] = "bold"
        o.setdefault("title_weight", "normal")
        titles = self._titles_drawn()
        if titles:
            # (each title at its place; the panel's title, which its room and description go by, the last one set)
            last = self._opts.get("_title_drawn")
            o["title"], o["titles"] = next((t[1] for t in titles if t[0] == last), titles[0][1]), titles
            o["title_size"] = max(t[2] for t in titles)
        else:
            o.pop("title", None)
        for a in ("x", "y"):
            if self._label_bold(a):
                o[a + "label_weight"] = "bold"
            if self._tick_weight(a):
                o[a + "tick_weight"] = "bold"
            if self._tick_weight(a, "minor"):
                o[a + "minor_weight"] = "bold"
        if self._tick_weight(""):
            o["offset_weight"] = "bold"
        o.setdefault("tick_format", "matplotlib")
        # (labeltop: the x tick labels drawn above the panel too, as matplotlib's label2)
        if self._opts.get("_xtick_labels_other"):
            o["xtick_labels_top"] = True
        if self._opts.get("_xminor_labels_other"):
            o["xminor_labels_top"] = True
        # (labeltop as set (None if not): a top x axis's labels are matplotlib's label2, shown by it)
        o["xtick_label2"] = self._opts.get("_xtick_labels_other")
        o.setdefault("frame", True)
        if self._pie_ticks():
            o["axes"], o["frame_hidden"] = True, True
        if o.get("frame_hidden") or o.get("axes", True) is False:
            o["facecolor"] = "none"  # (the frame or the axis off: matplotlib's background patch isn't drawn either)
        o.setdefault("margins", 0.05)
        # (axes.autolimit_mode 'round_numbers': an autoscaled view rounded out to its outer ticks, as matplotlib's
        # locator view_limits, unless autoscaled tight)
        if rcParams.get("axes.autolimit_mode") == "round_numbers" and not self._opts.get("_tight"):
            o["autolimit_round"] = True
        o.setdefault("autoscale", "matplotlib")
        # (the minor ticks set, with their labels: drawn where no major tick is)
        for a in ("x", "y"):
            mn = self._opts.get("_" + a + "minor")
            if mn:
                fmt = self._opts.get("_" + a + "minorfmt")
                # (None: the default formatter's, none on a linear axis, the LogFormatter's on a log one; labels by
                # position are given out after the minor ticks at a major one are left out, as matplotlib's)
                if fmt is not None and fmt[0] == "pos":
                    o[a + "minor_seq"] = list(fmt[1])
                    o[a + "minor"] = [(v, "") for v in mn]
                else:
                    o[a + "minor"] = list(zip(mn, _format_ticks(fmt, mn) if fmt is not None else [None] * len(mn)))
                if self._opts.get("_" + a + "minor_rotation"):
                    o[a + "minor_rotation"] = self._opts["_" + a + "minor_rotation"]
            if (self._opts.get(a + "ticklabels_pos") is not None or self._opts.get(a + "tick_strfmt") is not None) \
                    and self._opts.get(a + "scale") == "log":
                # (how many log decades the axis has room for, for labels set by position, or a colorbar's format=,
                # on a log axis)
                from matplotlib._axes_geometry import _tick_space
                o[a + "tick_space"] = _tick_space(self, a)
        # (the axes matplotlib's "no positive values" warning was given for, until the data or the scale changes)
        o["log_warned"] = _GroupWarned(self)
        # (turned tick labels measured as matplotlib's Agg renderer measures them, for their place and room alike)
        o["text_measure"] = _tick_text_extent
        o.setdefault("tick_bins", self._tick_bins())
        # (matplotlib clips to the Axes box itself, W51)
        o.setdefault("clip_exact", True)
        # (an aspect with adjustable 'box': the limits stay and the box
        # takes their shape, W04; with 'datalim', the limits the last
        # drawing moved, _apply_aspect, and the box as it is; MATLAB's
        # axes, drawn here, keep their box and widen the limits instead,
        # adjustable "_widen")
        if self._opts.get("aspect_ratio") is not None:
            if self.get_adjustable() == "box":
                o["fit_aspect"] = True
            elif self.get_adjustable() == "datalim":
                o.pop("aspect_ratio", None)
        for a in ("x", "y"):
            view = self._opts.get("_" + a + "view")
            if view is not None and o.get(a + "min") is None and o.get(a + "max") is None:
                # (in increasing order under an invert flag, which turns it; a view held decreasing (view_rev) turned)
                if self._opts.get("_" + a + "view_rev"):
                    o[a + "invert"] = not o.get(a + "invert")
                o[a + "min"], o[a + "max"] = sorted(view) if o.get(a + "invert") else view
        for k, v in self._style.items():
            if not k.startswith("_"):
                o.setdefault(k, v)
        leg = self.__dict__.get("_legend_obj")
        if leg is not None:
            o.update(leg._options())
        if o.get("legend") is None:
            o["legend"] = False  # matplotlib shows a legend only when asked
        for p in self._prims:
            if "_mapped" in p.__dict__:
                p._mapped()  # (colored again if its norm's limits have changed)
        prims = [q for p in self._prims if not p.options.get("hidden") for q in _by_zorder(p)]
        # (artists not drawn still count for the data limits, as matplotlib's)
        o["undrawn_prims"] = [p for p in self._prims if p.options.get("hidden")]
        for a in ("x", "y"):
            group = self._group(a)
            if not _PEEK[0] and len(group) > 1 and self._opts.get("_" + a + "off") and o.get(a + "min") is not None \
                    and o.get(a + "max") is not None:
                # (this Axes' autoscaling alone off, read first since data came: its view is the group's, the others
                # not autoscaling again until more data asks them to, as matplotlib's first read of a stale shared
                # view (#4135, #4198))
                _hold_view(group, a, (o[a + "min"], o[a + "max"]))
        for a in ("x", "y"):
            if len(self._group(a)) > 1 and o.get(a + "min") is None and o.get(a + "max") is None:
                # (with an Axes of the group whose autoscaling alone is off, the first to read autoscales the view
                # once, with its own margins and sticky edges, and the others hold it until data asks again, as
                # matplotlib's lazy shared view)
                lazy = any(g._opts.get("_" + a + "off") for g in self._group(a))
                o[a + "min"], o[a + "max"] = self._shared_limits(a, o)
                # (an Axes of the group whose autoscaling is off takes the view this one autoscaled, as the one view
                # matplotlib's shared Axes have)
                lim = (o[a + "max"], o[a + "min"]) if o.get(a + "invert") else (o[a + "min"], o[a + "max"])
                for g in self._group(a) if not _PEEK[0] else ():
                    if g is not self and g._opts.get("_" + a + "fixed") and g._opts.get("_" + a + "off"):
                        # (its direction in the limits: no invert flag left to turn them again)
                        g._opts[a + "min"], g._opts[a + "max"] = lim
                        g._opts.pop(a + "invert", None)
                if lazy and not _PEEK[0]:
                    _hold_view(self._group(a), a, lim, self)
        for a in ("x", "y"):
            # (none when the Axes' use_sticky_edges is off, as matplotlib's autoscale_view)
            if self._opts.get("_" + a + "sticky") and getattr(self, "use_sticky_edges", True):
                o[a + "sticky"] = list(self._opts["_" + a + "sticky"])
        if o.get("grid") and ("_grid_state" in self._opts or "_grid_on" in self._style or "_grid_dash" in self._style):
            from matplotlib import _grid
            o["gridlines"] = _grid.drawn(self)
        # (set_axis_off, axis('off'): no grid or background patch either, as matplotlib's)
        if self._opts.get("_axis_off"):
            o["grid"] = False
            o.pop("facecolor", None)
        o["box_aspect"], o["anchor"] = self.__dict__.get("_box_aspect"), self._anchor_xy()
        if not self._framed():
            # (no background and no frame, its ticks and labels still drawn)
            o["frame_off"] = True
        if not self._has_patch():
            o.pop("facecolor", None)
        # (a twin (twinx): drawn in its host's plot area (Figure._panels), its y axis on the right, its label read
        # upwards, its x axis and patch not shown, as matplotlib's)
        if "_twin_host" in self.__dict__:
            o["twin_host"] = True
            o["yaxis_side"], o["ylabel_rotation"] = "right", 90
            for k in ("xlabel", "xminor", "xminor_seq"):
                o.pop(k, None)
        return Panel(prims, **o)


# (the name Axes.axis's __qualname__ gives, so pickle finds the unbound method by it, as matplotlib's)
_AxesBase = Axes


def _rotation(r):
    """matplotlib's text rotation in degrees ('horizontal' 0, 'vertical' 90)."""
    if isinstance(r, str):
        return {"horizontal": 0.0, "vertical": 90.0}[r]
    return float(r) % 360


def _labelrotation(r):
    # tick_params' labelrotation as matplotlib's Tick takes it: an angle, a mode ('default' or 'auto', upright on an
    # Axes such as these, as matplotlib's) or (mode, angle); the angle mod 360, as Text.get_rotation reports it (1e20 is
    # 280, nan stays nan; None upright, as Text.set_rotation takes it)
    if isinstance(r, str):
        mode, angle = r, 0
    elif isinstance(r, (tuple, list)):
        mode, angle = r
    else:
        mode, angle = "default", r
    if mode not in ("auto", "default"):
        raise ValueError("%r is not a valid value for labelrotation. Supported values are 'auto', 'default'" % (mode,))
    return float(angle if angle is not None else 0) % 360


def _tick_text_extent(s, px, bold=False):
    # (width, ascent, height) in pixels of a tick label s at size px (pixels at 100 dpi), as matplotlib's Agg renderer
    # measures DejaVu Sans (_tight_layout's measure)
    from matplotlib._tight_layout import _line_extents
    w, a, below, _ = _line_extents(s, px / PT, 100, bold)
    return w, a, a + below


class _AxesFraction:
    _axes_fraction = True


def _axes_bool(k):
    # (Python's bool or numpy's, by identity: a class of the user's is an index as any other; numpy not imported, no
    # key can be its bool)
    import sys
    np_bool = getattr(sys.modules.get("numpy"), "bool_", None)
    return type(k) is bool or (np_bool is not None and type(k) is np_bool)


def _axes_key(k):
    # (one entry of an index into a subplots array, read once, as numpy reads it: ('i', n) an integer (an int subclass by
    # its value), ('s', slice), ('b', flag) a bool (Python's or numpy's: a 0-d mask, never the row 0 or 1), ('n',) None,
    # numpy.newaxis, and ('e',) '...'. A list, tuple or array inside the index is numpy's fancy indexing, refused here)
    if k is Ellipsis:
        return ("e",)
    if k is None:
        return ("n",)
    if isinstance(k, slice):
        return ("s", k)
    if _axes_bool(k):
        return ("b", bool(k))
    if isinstance(k, int):
        return ("i", int.__index__(k))
    # (a list or tuple subclass with __index__ is that one index, as numpy reads it)
    if isinstance(k, (list, tuple)) and not hasattr(type(k), "__index__") or getattr(k, "ndim", 0):
        raise TypeError("sagebrush: a subplots array is indexed only by integers, slices, booleans, '...' and None "
                        "here, not by %r (numpy's fancy indexing isn't supported)" % (k,))
    if hasattr(type(k), "__index__"):
        return ("i", operator.index(k))
    raise IndexError("only integers, slices (`:`), ellipsis (`...`), numpy.newaxis (`None`) and integer or boolean "
                     "arrays are valid indices")


def _axes_value(v, depth):
    # (the shape and items, in order, of what is assigned to depth axes of a subplots array, as numpy reads it into an
    # object array: an axes array or numpy array as it is, a list or tuple of equal-shaped ones an axis more, down to
    # depth axes; anything else, a list deeper down too, one item)
    import sys
    if isinstance(v, _AxesArray):
        return v.shape, v._flat()
    nd = getattr(sys.modules.get("numpy"), "ndarray", None)
    if nd is not None and isinstance(v, nd):
        return tuple(v.shape), list(v.flat)
    if not depth or not isinstance(v, (list, tuple)):
        return (), [v]
    parts = [_axes_value(x, depth - 1) for x in v]
    if parts and all(p[0] == parts[0][0] for p in parts):
        return (len(v),) + parts[0][0], [x for p in parts for x in p[1]]
    return (len(v),), list(v)


def _shape_str(shape):
    # (a shape as numpy's messages write it: (3,), (2,3))
    return "(%s)" % (",".join(str(d) for d in shape) + ("," if len(shape) == 1 else ""))


class _AxesArray:
    """What subplots() returns for several axes: indexable like a numpy array."""

    def __init__(self, rows, squeeze_1d, ncols=None):
        # (a grid of rows, or with squeeze_1d one axis of the rows' Axes in order; ncols kept apart from the rows: a
        # grid with no rows still has its columns)
        ncols = len(rows[0]) if ncols is None and rows else (ncols or 0)
        shape = (sum(len(r) for r in rows),) if squeeze_1d else (len(rows), ncols)
        self._init(shape, [(r, c) for r in rows for c in range(len(r))])

    def _init(self, shape, cells):
        # (each item a place (list, position) in the lists it shares, in numpy's C order: indexed by integers, slices,
        # '...' and None the array is a view as numpy's, s = a[:, 0]; s[1] = x sets a[1, 0])
        self._shape = shape
        self._cells = cells

    @classmethod
    def _of(cls, shape, cells):
        a = cls.__new__(cls)
        a._init(shape, cells)
        return a

    @property
    def T(self):
        """Transpose the grid, retaining the shared Axes cells."""
        import numpy as np
        indices = np.arange(len(self._cells)).reshape(self._shape).T.ravel()
        return _AxesArray._of(self._shape[::-1], [self._cells[i] for i in indices.tolist()])

    def _flat(self):
        return [r[c] for r, c in self._cells]

    def _select(self, key):
        # (numpy's indexing of this array by key: the shape of the result and its places in this array's lists, whether
        # it is a single item (integers on every axis, no '...') and whether numpy's result is a copy (a bool in the
        # key, numpy's advanced indexing; ints, slices, '...' and None give a view))
        ks = [_axes_key(k) for k in (key if isinstance(key, tuple) else (key,))]
        shape = self._shape
        ndim = len(shape)
        ell = [j for j, k in enumerate(ks) if k[0] == "e"]
        if len(ell) > 1:
            raise IndexError("an index can only have a single ellipsis ('...')")
        n = sum(k[0] in "is" for k in ks)
        if n > ndim:
            raise IndexError("too many indices for array: array is %d-dimensional, but %d were indexed" % (ndim, n))
        fill = [("s", slice(None))] * (ndim - n)
        ks = ks[:ell[0]] + fill + ks[ell[0] + 1:] if ell else ks + fill
        # (each entry against its axis: an int out of bounds is numpy's IndexError even when another axis is empty,
        # a[:0, 2]; a slice becomes the range of positions it picks)
        picks, axis = [], 0
        for k in ks:
            if k[0] in "is":
                size = shape[axis]
                if k[0] == "s":
                    picks.append(range(*k[1].indices(size)))
                else:
                    j = k[1]
                    if not -size <= j < size:
                        raise IndexError("index %d is out of bounds for axis %d with size %d" % (j, axis, size))
                    picks.append(j % size)
                axis += 1
            else:
                picks.append(None)
        bools = [k[1] for k in ks if k[0] == "b"]
        # (the result's axes: a slice's, one for each None; with a bool, the ints and bools are numpy's advanced
        # indices, one axis as long as all the bools are True (1) or not (0), where the first of them is when they are
        # side by side, else first)
        adv = [j for j, k in enumerate(ks) if bools and k[0] in "ib"]
        together = adv and adv == list(range(adv[0], adv[-1] + 1))
        axes = [] if not adv or together else [("a", None)]
        for j, k in enumerate(ks):
            if k[0] == "s":
                axes.append(("s", j))
            elif k[0] == "n":
                axes.append(("n", None))
            elif together and j == adv[0]:
                axes.append(("a", None))
        dims = [len(picks[j]) if t == "s" else (int(all(bools)) if t == "a" else 1) for t, j in axes]
        # (the result's places: from the item the ints pick, a slice's axis stepping by its stride in this array)
        strides, s = [], 1
        for size in reversed(shape):
            strides.insert(0, s)
            s *= size
        stride_of, base, a = {}, 0, 0
        for j, k in enumerate(ks):
            if k[0] in "is":
                stride_of[j] = strides[a]
                if k[0] == "i":
                    base += picks[j] * strides[a]
                a += 1
        cells = []

        def walk(d, pos):
            if d == len(axes):
                cells.append(self._cells[pos])
                return
            t, j = axes[d]
            if t == "s":
                for p in picks[j]:
                    walk(d + 1, pos + p * stride_of[j])
            else:
                for _ in range(dims[d]):
                    walk(d + 1, pos)

        walk(0, base)
        single = not dims and not ell and not bools and all(k[0] == "i" for k in ks)
        return tuple(dims), cells, single, bool(bools)

    @staticmethod
    def _take(seq, i):
        # (a list of indices picks those items in that order, negative ones from the end; a list of bools as long as
        # seq picks where it is True, as numpy's integer and boolean array indexing; an index out of range is
        # numpy's IndexError. The list is read as numpy.asarray reads it: bools (numpy's too) alone are a mask, with
        # an int they are 0 and 1; a Python int from 2**63 to 2**64 - 1 or a numpy.uint64 makes the array uint64,
        # whose indices wrap to intp (2**64 - 1 is -1), and uint64 with a signed int is float64; a float or any
        # other object is no integer array, numpy's IndexError)
        n = len(seq)
        bad = IndexError("only integers, slices (`:`), ellipsis (`...`), numpy.newaxis (`None`) and integer or "
                         "boolean arrays are valid indices")
        import sys
        np = sys.modules.get("numpy")  # (no numpy scalar can be in the list unless numpy was imported)
        kinds, vals = set(), []
        for j in i:
            if isinstance(j, (list, tuple)) or getattr(j, "ndim", 0):
                raise TypeError("a nested list or array as an index of a subplots array is not supported")
            # (a numpy scalar's kind is its type's; a `dtype` attribute on anything else, an int subclass too, is
            # not looked at, as numpy.asarray reads it)
            if np is not None and isinstance(j, np.generic):
                if isinstance(j, np.bool_):
                    k = "b"
                elif isinstance(j, np.uint64):
                    k = "u64"
                elif isinstance(j, np.unsignedinteger):
                    k = "u"
                elif isinstance(j, np.signedinteger):
                    k = "i"
                else:
                    raise bad
                v = int(j)
            elif isinstance(j, bool):
                k, v = "b", int(j)
            elif isinstance(j, int):
                v = int(j)
                if -2**63 <= v < 2**63:
                    k = "i"
                elif 0 <= v < 2**64:
                    k = "u64"
                else:
                    raise bad
            else:
                raise bad
            kinds.add(k)
            vals.append(v)
        if kinds == {"b"}:
            if len(vals) != n:
                raise IndexError("boolean index did not match indexed array along axis 0; size of axis is %d but size "
                                 "of corresponding boolean axis is %d" % (n, len(vals)))
            return [x for x, b in zip(seq, vals) if b]
        if "u64" in kinds and "i" in kinds:
            raise bad
        out = []
        for j in vals:
            if j >= 2**63:
                j -= 2**64
            if not -n <= j < n:
                raise IndexError("index %d is out of bounds for axis 0 with size %d" % (j, n))
            out.append(seq[j])
        return out

    def __getitem__(self, i):
        # (a list, one not an index itself, picks along the first axis by position or by a mask, numpy's integer or
        # boolean array indexing: the picked blocks in that order, a copy as numpy's)
        if isinstance(i, list) and not hasattr(type(i), "__index__"):
            if not self._shape:
                raise IndexError("too many indices for array: array is 0-dimensional, but 1 were indexed")
            block = 1
            for d in self._shape[1:]:
                block *= d
            picks = self._take(range(self._shape[0]), i)
            vals = [r[c] for j in picks for r, c in self._cells[j * block:(j + 1) * block]]
            return _AxesArray._of((len(picks),) + self._shape[1:], [(vals, k) for k in range(len(vals))])
        shape, cells, single, copy = self._select(i)
        if single:
            r, c = cells[0]
            return r[c]
        if copy:
            vals = [r[c] for r, c in cells]
            cells = [(vals, k) for k in range(len(vals))]
        return _AxesArray._of(shape, cells)

    def __setitem__(self, i, v):
        # (as numpy's: one item, a 0-d one too, takes v as it is; several take v broadcast to their shape, an Axes to all
        # of them, a list or tuple of Axes along the last axis)
        shape, cells, _, _ = self._select(i)
        if not shape:
            r, c = cells[0]
            r[c] = v
            return
        keys = i if isinstance(i, tuple) else (i,)
        # (a 0-d array's bool is a mask of the whole array, numpy's boolean assignment: v read as numpy.asarray reads it)
        mask = not self._shape and len(keys) == 1 and _axes_bool(keys[0])
        given, vals = _axes_value(v, 32 if mask else len(shape))
        if mask and len(given) > 1:
            raise TypeError("NumPy boolean array indexing assignment requires a 0 or 1-dimensional input, input has %d "
                            "dimensions" % len(given))
        if mask and len(vals) not in (1, len(cells)):
            raise ValueError("NumPy boolean array indexing assignment cannot assign %d input values to the %d output "
                             "values where the mask is true" % (len(vals), len(cells)))
        extra = max(0, len(given) - len(shape))
        vshape, lead = given[extra:], max(0, len(shape) - len(given))
        if any(d != 1 for d in given[:extra]) or any(d not in (1, shape[lead + j]) for j, d in enumerate(vshape)):
            raise ValueError("could not broadcast input array from shape %s into shape %s"
                             % (_shape_str(given), _shape_str(shape)))
        vstrides, s = [], 1
        for d in reversed(vshape):
            vstrides.insert(0, 0 if d == 1 else s)
            s *= d
        # (all of v read before any of it is set: s[:] = s[::-1] reverses, as numpy's)
        for k, (r, c) in enumerate(cells):
            pos, rest = 0, k
            for j in range(len(shape) - 1, lead - 1, -1):
                rest, q = divmod(rest, shape[j])
                pos += q * vstrides[j - lead]
            r[c] = vals[pos]

    def __iter__(self):
        if not self._shape:
            raise TypeError("iteration over a 0-d array")
        if len(self._shape) == 1:
            return iter(self._flat())
        return iter([self[k] for k in range(self._shape[0])])

    def __bool__(self):
        # (a 0-d grid is as true as its Axes, as numpy's; otherwise by its length, as before)
        return bool(self._cells[0][0][self._cells[0][1]]) if not self._shape else len(self) > 0

    def __len__(self):
        if not self._shape:
            raise TypeError("len() of unsized object")
        return self._shape[0]

    def __str__(self):
        # (as print shows numpy's object array of Axes, what matplotlib's subplots returns: each item's repr, an axis in
        # brackets, rows wrapped at 75 columns, [] when empty; a 0-d one its item's str)
        if not self._shape:
            return str(self._flat()[0])
        if not self._cells:
            return "[]"
        words = [repr(x) for x in self._flat()]
        shape = self._shape

        def fmt(pos, axis, indent, width):
            left = len(shape) - axis
            if not left:
                return words[pos]
            step = 1
            for d in shape[axis + 1:]:
                step *= d
            inner, n = indent + " ", shape[axis]
            if left == 1:
                out, line = "", indent
                for k in range(n):
                    word = fmt(pos + k * step, axis + 1, inner, width - 1)
                    # (each item leaves room for the ']' that closes its row)
                    if len(line) + len(word) > width - 1 and len(line) > len(indent):
                        out, line = out + line.rstrip() + "\n", indent
                    line += word + (" " if k < n - 1 else "")
                out += line
            else:
                out = (("\n" * (left - 1)) + indent).join(fmt(pos + k * step, axis + 1, inner, width - 1)
                                                         for k in range(n))
                out = indent + out
            return "[" + out[len(indent):] + "]"

        return fmt(0, 0, " ", 75)

    @property
    def flat(self):
        return self._flat()

    def ravel(self):
        return self._flat()

    flatten = ravel

    @property
    def shape(self):
        return self._shape

    def copy(self):
        """A new axes array of the same Axes (not a view: assigning to it leaves this one as it is)."""
        vals = self._flat()
        return _AxesArray._of(self._shape, [(vals, k) for k in range(len(vals))])

    def __array__(self, dtype=None, copy=None):
        # (np.asarray(axs) is the object array matplotlib's subplots returns, its shape this one's, a 0-d one too)
        import numpy as np
        vals = self._flat()
        out = np.empty(len(vals), dtype=object)
        for k, ax in enumerate(vals):
            out[k] = ax
        out = out.reshape(self._shape)
        return out if dtype is None else out.astype(dtype)

    # (elementwise, as numpy's object arrays: a[:2] == a[:2] is all True though the two slices are new objects)
    def __eq__(self, other):
        return self.__array__() == (other.__array__() if isinstance(other, _AxesArray) else other)

    def __ne__(self, other):
        return self.__array__() != (other.__array__() if isinstance(other, _AxesArray) else other)

    __hash__ = None


class Figure:
    __sagebrush_missing__ = _hint_known("matplotlib.figure.Figure", "matplotlib's Figure", _names.FIGURE)

    def __init__(self, figsize=None, dpi=None, facecolor=None, **kw):
        fs = figsize or rcParams["figure.figsize"]
        self._size = (float(fs[0]), float(fs[1]))
        # (the figure's dpi is what savefig uses by default; on screen the
        # SVG has 100 units per inch)
        self.dpi = self._original_dpi = float(dpi) if dpi is not None else float(rcParams.get("figure.dpi", 100.0))
        # (the facecolor as it is when the figure is made, as matplotlib's;
        # given, it also colors the figure's SVG)
        # (or set in rcParams to other than white: the theme's otherwise)
        self._facecolor_given = facecolor is not None or rcParams._given("figure.facecolor") is not None
        if facecolor is not None:
            _css_color(facecolor)  # (an invalid one is matplotlib's ValueError here)
        self._facecolor = facecolor if facecolor is not None else rcParams.get("figure.facecolor", "white")
        # (the edge color as the figure is made: edgecolor= or rcParams' figure.edgecolor, Figure.patch's)
        from matplotlib.colors import to_rgba as _to_rgba_
        # (read now: an invalid one matplotlib's ValueError, a list changed later not followed)
        self._edge0 = _to_rgba_(kw.get("edgecolor") if kw.get("edgecolor") is not None else rcParams.get("figure.edgecolor", "white"))
        self.axes = []
        self._ca = None  # (plt.axes(ax)'s selection, and len(axes) then)
        # (the subplot parameters subplots_adjust set, or None; and rcParams'
        # when the figure was made, which it starts from and the grid uses
        # until then, as matplotlib's SubplotParams)
        self._subplotpars = None
        self._subplotpars0 = {k: float(rcParams["figure.subplot." + k]) for k in
                              ("left", "bottom", "right", "top", "wspace", "hspace")}
        self._suptitle = self._suptitle_text = None
        self._grid = (1, 1)
        self.legends = []  # (the figure's legends, legend(): drawn in this order, over its Axes)
        self.number, self._label = None, ""  # (pyplot's number of it, and its label)

    def get_label(self):
        return self._label

    def set_label(self, s):
        self._label = "" if s is None else str(s)

    def __repr__(self):
        return "<Figure size %dx%d with %d Axes>" % (self._size[0] * 100, self._size[1] * 100, len(self.axes))

    def _select(self, ax):
        """ax the figure's current Axes, put in the figure again if it was taken out"""
        if ax.figure is not self:
            raise ValueError("The Axes must have been created in the present figure")
        if ax not in self.axes:
            self.axes.append(ax)
        self._ca = (ax, len(self.axes))
        return ax

    def _construct(self, cls, kw, rect, place):
        """A new Axes of class cls at rect, with its constructor options kw, then added to the figure and made
        current: one whose options raise is never added, as matplotlib's"""
        ax = cls(self, _Cell(rect))
        place(ax)
        try:
            _axes_options(ax, kw)
        except BaseException:
            # (nor left in the group of the Axes it was to share an axis with)
            for shared in (ax._shared, ax.__dict__.get("_shared3") or {}):
                for group in shared.values():
                    if group:
                        group[:] = [g for g in group if g is not ax]
            raise
        # (what plt.subplot compares, to choose this Axes again)
        ax._projection_init = (cls, kw)
        return self._select(ax)

    def add_axes(self, rect, **kw):
        """Axes at [left, bottom, width, height] (fractions of the figure); projection='3d' a 3-D Axes.  Keywords are
        the Axes' properties (title=, xlim=, facecolor=, ...); sharex= and sharey= an Axes to share an axis with.  An
        Axes of the figure given as rect is made current."""
        if isinstance(rect, Axes):
            return self._select(rect)
        l, b, w, h = [float(v) for v in rect]
        if not all(math.isfinite(v) for v in (l, b, w, h)):
            raise ValueError("all entries in rect must be finite not %s" % (rect,))
        cls = _projection_class(kw, "add_axes")
        if w < 0 or h < 0:
            raise ValueError("Width and height specified must be non-negative")

        def place(ax):
            ax._bounds = (l, b, w, h)
            ax._opts["exact"] = True
        return self._construct(cls, kw, (l, 1 - b - h, w, h), place)

    def add_gridspec(self, nrows=1, ncols=1, **kw):
        from matplotlib.gridspec import GridSpec
        return GridSpec(nrows, ncols, figure=self, **kw)

    def colorbar(self, mappable=None, cax=None, ax=None, **kw):
        return _colorbar(self, mappable, cax, ax, **kw)

    def add_subplot(self, *args, **kw):
        """A new Axes on a grid of the figure: add_subplot(nrows, ncols, index) (index a pair (first, last) to span),
        add_subplot(235) or add_subplot(gs[i, j]); projection='3d' a 3-D Axes.  Keywords are the Axes' properties
        (title=, xlim=, facecolor=, ...); sharex= and sharey= an Axes to share an axis with.  An Axes of the figure
        given alone is made current."""
        if "figure" in kw:
            raise TypeError("add_subplot() got an unexpected keyword argument 'figure'")
        if len(args) == 1 and isinstance(args[0], Axes) and "_subplot_at" in args[0].__dict__:
            return self._select(args[0])
        cls = _projection_class(kw, "add_subplot")
        spec = self._subplot_place(args or (1, 1, 1))
        grid, box = spec.get_gridspec(), None
        nrows, ncols, k, last = spec.get_geometry()
        if getattr(grid, "_even", False) and k == last:
            rect = (k % ncols / ncols, k // ncols / nrows, 1 / ncols, 1 / nrows)
        else:
            box = spec.get_position(self)
            rect = (box.x0, 1 - box.y1, box.width, box.height)

        def place(ax):
            ax._subplot_at = spec
            if box is None:
                ax._grid = (nrows, ncols)
            else:
                ax._spec, ax._spec_box, ax._opts["exact"] = spec, box, True
        return self._construct(cls, kw, rect, place)

    def _subplot_place(self, args):
        """where add_subplot's positional arguments put an Axes: the SubplotSpec given, or one of the grid of that shape
        the figure's Axes are on already, else of a new, even one"""
        from matplotlib.gridspec import SubplotSpec, _count, _even_grid, top_grid
        import operator
        if len(args) == 1:
            if isinstance(args[0], SubplotSpec):
                return args[0]
            try:
                nrows, ncols, index = (int(d) for d in str(operator.index(args[0])))
            except (TypeError, ValueError):
                raise ValueError("Single argument to subplot must be a three-digit integer, not %r" % (args[0],)) from None
        elif len(args) == 3:
            nrows, ncols, index = args
        else:
            raise TypeError("subplot() takes 1 or 3 positional arguments but %d were given" % len(args))
        nrows, ncols = _count(nrows, "rows"), _count(ncols, "columns")
        grid = next((g for g in map(top_grid, self.axes) if g is not None and g.get_geometry() == (nrows, ncols)), None)
        if isinstance(index, tuple) and len(index) == 2:
            i, j = index
            if not all(hasattr(v, "__index__") for v in index):
                raise ValueError("Subplot specifier tuple must contain integers, not %s" % (index,))
        else:
            if not hasattr(index, "__index__") or not 1 <= index <= nrows * ncols:
                raise ValueError("num must be an integer with 1 <= num <= %d, not %r" % (nrows * ncols, index))
            i = j = int(index)
        return (grid or _even_grid(self, nrows, ncols))[i - 1:j]

    def subplots(self, nrows=1, ncols=1, *, sharex=False, sharey=False, squeeze=True, width_ratios=None,
                 height_ratios=None, subplot_kw=None, gridspec_kw=None):
        """A grid of new Axes on this figure, as matplotlib's Figure.subplots: one Axes, or an array of them."""
        spec = dict(gridspec_kw or {})
        for k, v in (("height_ratios", height_ratios), ("width_ratios", width_ratios)):
            if v is not None:
                if k in spec:
                    raise ValueError("'%s' must not be defined both as parameter and as key in 'gridspec_kw'" % k)
                spec[k] = v
        from matplotlib.gridspec import _even_grid
        gs = self.add_gridspec(nrows, ncols, **spec) if spec else _even_grid(self, nrows, ncols)
        return self._subplots(gs, nrows, ncols, sharex, sharey, squeeze, subplot_kw)

    def _subplots(self, gs, nrows, ncols, sharex, sharey, squeeze, subplot_kw):
        sharex, sharey = _share_mode(sharex, "sharex"), _share_mode(sharey, "sharey")
        # (subplot_kw: each Axes a 3-D one for projection='3d', with that Axes' other options)
        proj = dict(subplot_kw or {})
        # (shared as matplotlib's: each Axes made sharing with the first of its row, column or grid (None for that one);
        # and the tick labels a shared axis repeats are left to the bottom row and the first column, its label_outer)
        rows = [[] for _ in builtin_range(nrows)]
        lead = {"all": lambda r, c: rows[0][0] if r or c else None, "row": lambda r, c: rows[r][0] if c else None,
                "col": lambda r, c: rows[0][c] if r else None, "none": lambda r, c: None}
        for r in builtin_range(nrows):
            for c in builtin_range(ncols):
                proj["sharex"], proj["sharey"] = lead[sharex](r, c), lead[sharey](r, c)
                rows[r].append(self.add_subplot(gs[r, c], **proj))
        for r in builtin_range(nrows):
            for c in builtin_range(ncols):
                ax = rows[r][c]
                if sharex in ("all", "col") and r < nrows - 1:
                    ax._opts["xtick_labels"] = False
                if sharey in ("all", "row") and c > 0:
                    ax._opts["ytick_labels"] = False
        if squeeze and nrows == 1 and ncols == 1:
            return rows[0][0]
        return _AxesArray(rows, bool(squeeze and (nrows == 1 or ncols == 1)))

    def gca(self):
        # (the Axes plt.axes(ax) selected stays current until another is
        # added; fig.axes keeps its order, the order the panels are drawn in)
        ca = self._ca
        if ca is not None and ca[1] == len(self.axes) and ca[0] in self.axes:
            return ca[0]
        return self.axes[-1] if self.axes else self.add_subplot()

    def legend(self, *args, **kw):
        """A legend of the whole figure, as matplotlib's Figure.legend: the labelled artists of all its Axes (in
        fig.axes order), or legend(labels), legend(handles, labels), with Axes.legend's options; loc and
        bbox_to_anchor in figure fractions, borderaxespad from the figure's edges.  Each call adds one (fig.legends),
        drawn over the Axes.  Returns the Legend."""
        if len(args) > 2:
            raise TypeError("legend() takes 0-2 positional arguments but %d were given" % len(args))
        if kw.get("loc") in ("best", 0) and not isinstance(kw.get("loc"), bool):
            raise ValueError("Automatic legend placement (loc='best') not implemented for figure legend")
        # (an Axes of its own over the whole figure, never in fig.axes: its legend() gathers every Axes' artists)
        over = Axes(self, _Cell((0, 0, 1, 1)))
        over.__dict__["_legend_handles"] = lambda: [h for ax in self.axes for h in ax._legend_handles()]
        over.__dict__["_legend_figure"] = self
        if kw.get("borderaxespad") is None:
            kw["borderaxespad"] = 0.5  # (matplotlib's legend.borderaxespad, from the figure's edges)
        leg = over.legend(*args, **kw)
        # (Legend.remove takes it out of this list, the one it is appended to: fig.legends once the legend is made
        # (a labels iterator that clears the figure has run), as matplotlib's remove method; a fig.clear() since
        # keeps it)
        over.__dict__["_figure_legends"] = self.legends
        self.legends.append(leg)
        return leg

    def suptitle(self, s, **kw):
        """The figure's title, a Text: its size and weight those given, else rcParams' figure.titlesize and
        figure.titleweight each time, as matplotlib's."""
        from matplotlib.text import Text as Text_, _both_weights, _font_size, _font_weight, _weight_arg, _FONT_KEYS, _font_props
        _both_weights(kw, ("fontsize", "size"))
        given, weight = _weight_arg(None, kw)
        # (font properties given: their size and weight, or rcParams' font.size and font.weight, not the figure title's)
        fp = [kw[k] for k in kw if k in _FONT_KEYS]
        size = kw.get("fontsize", kw.get("size", _font_props(fp[-1], "size") if fp else _rc_font("figure.titlesize")))
        size = _font_size(size)
        weight = weight if given else _font_weight(rcParams["figure.titleweight"])
        if self._suptitle_text is None:
            self._suptitle_text = Text_._bound(lambda: self._suptitle, lambda t: setattr(self, "_suptitle", t), own=("fontsize",))
            self._suptitle_text._x, self._suptitle_text._y = 0.5, 0.98
        self._suptitle = "" if s is None else str(s)
        t = self._suptitle_text
        t._ha, t._va, t._size, t._weight = "center", "top", size, weight
        return t

    def _suptitle_style(self):
        # (render_svg's title_size and title_weight)
        t = self._suptitle_text
        return {} if t is None or getattr(self, "_markup", None) else {
            "title_size": t._size * PT, "title_weight": "bold" if t._bold() else "normal"}

    def tight_layout(self, **kw):
        """Subplot parameters that leave room for each subplot's tick labels, axis labels and title, as matplotlib's
        tight_layout computes them (from the sizes those texts have in its default font): set as subplots_adjust
        would. Keywords as matplotlib's: pad=1.08, h_pad and w_pad in multiples of the font size; rect = (left, bottom,
        right, top), the part of the figure the subplots and their labels fit in."""
        from matplotlib._tight_layout import tight_layout
        bad = [k for k in kw if k not in ("pad", "h_pad", "w_pad", "rect")]
        if bad:
            raise TypeError("Figure.tight_layout() got an unexpected keyword argument %r" % bad[0])
        tight_layout(self, pad=kw.get("pad", 1.08), h_pad=kw.get("h_pad"), w_pad=kw.get("w_pad"), rect=kw.get("rect"))

    def subplots_adjust(self, left=None, bottom=None, right=None, top=None, wspace=None, hspace=None):
        """The subplot parameters of this figure's grid, as matplotlib's: those
        given change, the others stay (rcParams' when the figure was made, until
        set); its grid Axes are
        then drawn where matplotlib puts them, the box the plot area and the
        labels outside it."""
        pars = dict(self._subplotpars or self._subplotpars0)
        for k, v in (("left", left), ("bottom", bottom), ("right", right), ("top", top), ("wspace", wspace), ("hspace", hspace)):
            if v is not None:
                pars[k] = float(v)
        if pars["left"] >= pars["right"]:
            raise ValueError("left cannot be >= right")
        if pars["bottom"] >= pars["top"]:
            raise ValueError("bottom cannot be >= top")
        # (each subplot goes back to its grid cell, as matplotlib's subplots_adjust puts every subplot where its
        # subplot spec says, a position set on it before included; spacing that leaves no room raises here, the
        # parameters and positions as they were)
        from matplotlib._axes_geometry import position, _uses_grid
        old = self._subplotpars
        kept = [(ax, ax._rect, getattr(ax, "_bounds", None), ax._opts.get("exact"), getattr(ax, "_grid_cell", None)) for ax in self.axes]
        self._subplotpars = pars
        try:
            for ax in self.axes:
                # (a colorbar made with use_gridspec=False stays where it was made; its parent back in its own cell,
                # as matplotlib's subplots_adjust puts it, whether or not the parameters changed)
                for g in getattr(ax, "_cbs", None) or []:
                    if g.get("frozen") is not None:
                        g["released"] = True
                cell = getattr(ax, "_grid_cell", None)
                if cell is not None:
                    ax._rect, ax._bounds, ax._grid_cell = cell[0], None, None
                    if cell[1]:
                        ax._opts["exact"] = cell[1]
                    else:
                        ax._opts.pop("exact", None)
                if _uses_grid(ax) and not getattr(ax, "_cbs", None) and getattr(ax, "_cb_of", None) is None:
                    position(ax, original=True)
            if any(getattr(ax, "_spec", None) is not None for ax in self.axes):
                from matplotlib.gridspec import move_axes
                move_axes(self)
        except BaseException:
            self._subplotpars = old
            for ax, rect, b, exact, cell in kept:
                ax._rect, ax._bounds, ax._grid_cell = rect, b, cell
                if exact:
                    ax._opts["exact"] = exact
                else:
                    ax._opts.pop("exact", None)
            raise

    @property
    def canvas(self):
        """The figure's canvas: draw(), get_width_height()."""
        from matplotlib._axes_geometry import FigureCanvas
        return FigureCanvas(self)

    @property
    def patch(self):
        """The figure's background rectangle, as matplotlib's Figure.patch (one object, a Rectangle): its face is
        the figure's facecolor (set_facecolor, set_alpha), set_visible(False) a transparent background."""
        p = self.__dict__.get("_patch_obj")
        if p is None:
            p = self.__dict__["_patch_obj"] = _figure_patch_class()(self, self._facecolor, self._edge0)
        return p

    def set_size_inches(self, w, h=None, forward=True):
        # (as matplotlib's: the pair made an array, which must be finite and not negative; a zero size is allowed)
        import numpy as np
        if h is None:
            w, h = w
        if w is None or h is None:
            raise ValueError("Figure.set_size_inches does not accept None; provide both width and height explicitly")
        size = np.array([w, h])
        from decimal import Decimal
        from fractions import Fraction
        # (NumPy makes a Decimal or a Fraction an object array, which isfinite refuses)
        if size.dtype.kind in "USO" or isinstance(w, (Decimal, Fraction)) or isinstance(h, (Decimal, Fraction)):
            raise TypeError("ufunc 'isfinite' not supported for the input types, and the inputs could not be safely "
                            "coerced to any supported types according to the casting rule ''safe''")
        if not np.isfinite(size).all():
            raise ValueError(f'figure size must be positive finite not {size}')
        if size.dtype.kind == "c":
            raise NotImplementedError("Figure.set_size_inches: a complex width or height is not supported in Sagebrush")
        if (size < 0).any():
            raise ValueError(f'figure size must be positive finite not {size}')
        if size.shape != (2,):
            raise ValueError("could not broadcast input array from shape %s into shape (2,)"
                             % ("(" + ",".join(str(d) for d in size.shape) + ")"))
        self._size = (float(size[0]), float(size[1]))

    def set_facecolor(self, color):
        """The figure's facecolor, as matplotlib's Figure.set_facecolor: an invalid color is to_rgba's ValueError; the
        figure is then drawn on it (as one given when it was made)."""
        from matplotlib.colors import to_rgba
        # (its RGBA now, as matplotlib's patch keeps it: a list changed later, or the color cycle, changes nothing;
        # None is rcParams["patch.facecolor"])
        self._facecolor = to_rgba(rcParams["patch.facecolor"] if color is None else color)
        self._facecolor_given = True

    def get_facecolor(self):
        """The figure's facecolor as an RGBA tuple, as matplotlib's."""
        from matplotlib.colors import to_rgba
        f = self._facecolor
        return f if isinstance(f, tuple) and len(f) == 4 and not isinstance(f[0], str) else to_rgba(f)

    def get_size_inches(self):
        import numpy as np
        return np.array(self._size)

    def get_figwidth(self):
        return self.get_size_inches()[0]

    def get_figheight(self):
        return self.get_size_inches()[1]

    def set_figwidth(self, val, forward=True):
        self.set_size_inches(val, self.get_figheight(), forward=forward)

    def set_figheight(self, val, forward=True):
        self.set_size_inches(self.get_figwidth(), val, forward=forward)

    def _panels(self):
        # (a draw reads each Axes' view in figure order, as matplotlib's: Axes._settle)
        # (an Axes not shown isn't read, nor drawn: an empty panel, unless a twin is drawn in its box)
        drawn = [self._shown(ax) or any(self._shown(t) for t in ax._twins()) for ax in self.axes]
        for ax, d in zip(self.axes, drawn):
            if d:
                ax._settle()
                ax._check_twins()
        for ax in self.axes:
            ax._apply_aspect()
        panels = [self._placed(ax) if d else (Panel([], axes=False, exact=True), (0, 0, 1, 1))
                  for ax, d in zip(self.axes, drawn)]
        if self.__dict__.get("_no_faces"):
            # (savefig(transparent=True): no Axes' background, whatever its color, as matplotlib's)
            for p, _ in panels:
                p.options.pop("facecolor", None)
        # (a twin (twinx) in its host's plot area: the host, before it in fig.axes, drawn first, with room on its
        # right for its twins' y axes)
        for i, ax in enumerate(self.axes):
            host = ax.__dict__.get("_twin_host")
            if host in self.axes:
                hp, rect = panels[self.axes.index(host)]
                p = panels[i][0]
                p._host_panel = hp
                hp.options["twin_room"] = hp.options.get("twin_room", []) + [p]
                if hp.options.get("exact"):
                    p.options["exact"] = hp.options["exact"]
                else:
                    p.options.pop("exact", None)
                panels[i] = (p, rect)
        self._align_margins(panels)
        # (drawn in the order of their zorders, those not shown left out but keeping their room: render_frame)
        for ax, (p, _) in zip(self.axes, panels):
            p.options["panel_z"], p.options["panel_hidden"] = ax.zorder, not self._shown(ax)
        # (the figure's legends (legend()), each over the whole figure, its box the figure's, drawn last: nothing of
        # its Axes but the legend)
        for leg in self.legends:
            over = getattr(leg, "_ax", None)
            if over is None or over.get_legend() is not leg or not leg.get_visible():
                continue
            p = over._panel()
            # (the legend alone: none of an Axes' background or grid, which rcParams would give its overlay)
            p.options.pop("facecolor", None)
            p.options.update(exact=True, axes=False, overlay=True, grid=False, panel_z=5)  # (a Legend's zorder)
            panels.append((p, (0, 0, 1, 1)))
        return panels or [(Panel([], frame=True), (0, 0, 1, 1))]

    @staticmethod
    def _shown(ax):
        # (an animated artist is left to the animation, not drawn with the figure, as matplotlib's)
        return bool(ax.get_visible()) and not ax.get_animated()

    def _drawn_axes(self):
        """the Axes a drawing shows, in the order it draws them (render_frame's)"""
        return sorted((ax for ax in self.axes if self._shown(ax)), key=lambda ax: ax.zorder)

    def _align_margins(self, panels):
        """The grid's panels, so that their plot areas line up: each takes the
        widest left and right margins of the panels in its grid column, and
        the tallest top and bottom margins of those in its row (the room their
        tick labels, axis labels and titles take), as render_frame lays out
        their boxes.  Exact panels (subplots_adjust, gridspec) are placed by
        matplotlib's positions already; fixed-aspect panels (imshow, axis
        equal) and colorbar Axes keep their own margins; a twin (twinx) is
        drawn in its host's plot area."""
        from matplotlib._axes_geometry import _uses_grid
        width, height = self._size[0] * 100, self._size[1] * 100
        from _graphics import suptitle_place
        top = suptitle_place(self._suptitle_style().get("title_size", 15))[1] if self._suptitle else 0
        cells = []
        for ax, (p, (fx, fy, fw, fh)) in zip(self.axes, panels):
            if p.options.get("exact") or not _uses_grid(ax) or getattr(ax, "_cbs", None) or getattr(ax, "_cb_of", None) is not None \
                    or "_twin_host" in ax.__dict__:
                continue
            # (a fixed aspect's plot area is shrunk to its shape inside the box, as matplotlib's apply_aspect, which
            # places it by its box: a floor from a neighbour's labels would move and shrink it instead)
            if p.options.get("fit_aspect") and p.options.get("aspect_ratio") not in (None, "automatic", "auto"):
                continue
            nrows, ncols = ax._grid
            row, col = min(nrows - 1, int(round(fy * nrows))), min(ncols - 1, int(round(fx * ncols)))
            # (the box render_frame gives it)
            w, h = fw * width - 8, fh * (height - top) - 4
            m = p.margins(fx * width + 4, top + fy * (height - top) + 2, w, h)
            cells.append((p, (nrows, ncols, row, col), m, (w, h)))
        cols, rows = {}, {}
        for _, (nr, nc, r, c), (l, t, rt, b), _ in cells:
            k = (nr, nc, c)
            cols[k] = (max(cols.get(k, (0, 0))[0], l), max(cols.get(k, (0, 0))[1], rt))
            k = (nr, nc, r)
            rows[k] = (max(rows.get(k, (0, 0))[0], t), max(rows.get(k, (0, 0))[1], b))
        # (shared only if every panel of the column (row) keeps its smallest plot width (height), 20 units, with
        # them, as render_frame's _min_top; else each keeps its own, rather than push a panel out of its box)
        for _, (nr, nc, r, c), _, (w, h) in cells:
            if cols[(nr, nc, c)] is not None and w - sum(cols[(nr, nc, c)]) < 20:
                cols[(nr, nc, c)] = None
            if rows[(nr, nc, r)] is not None and h - sum(rows[(nr, nc, r)]) < 20:
                rows[(nr, nc, r)] = None
        for p, (nr, nc, r, c), _, _ in cells:
            (l, rt), (t, b) = cols[(nr, nc, c)] or (0, 0), rows[(nr, nc, r)] or (0, 0)
            p.options["margins_at_least"] = (l, t, rt, b)

    def _placed(self, ax):
        """An Axes' panel and where it goes: in the figure's grid as the
        subplot parameters put it, once subplots_adjust set them (the box the
        plot area, as matplotlib's); else as before."""
        p = ax._panel()
        # (a 3-D Axes places itself, its square box from these parameters too: its _draw_rect)
        # (a figure with a colorbar placed by matplotlib's geometry: its other grid Axes placed by it too, aligned with
        # its parent as matplotlib's subplots are)
        # (and one with a box aspect or an anchor set, which places its box in matplotlib's)
        geometry = self._subplotpars is not None or any(
            getattr(a, "_cbs", None) or getattr(a, "_spec", None) is not None or a._anchor_xy() is not None or
            a.__dict__.get("_box_aspect") is not None for a in self.axes)
        if geometry and not getattr(ax, "_cbs", None) and getattr(ax, "_cb_of", None) is None \
                and getattr(ax, "name", None) != "3d" and not getattr(ax, "_cb_extend", None):
            from matplotlib._axes_geometry import position, _uses_grid
            if _uses_grid(ax):
                bb = position(ax, original=True)
                p.options["exact"] = True
                return p, (bb.x0, 1 - bb.y1, bb.x1 - bb.x0, bb.y1 - bb.y0)
        if getattr(ax, "_cb_box", False) or getattr(ax, "_cb_extend", None):
            # (an Axes a colorbar below or above took room from: its box as matplotlib's geometry leaves it, after its
            # aspect, at the colorbar's panchor)
            from matplotlib._axes_geometry import position
            bb = position(ax)
            p.options["exact"] = True
            return p, (bb.x0, 1 - bb.y1, bb.x1 - bb.x0, bb.y1 - bb.y0)
        owner = getattr(ax, "_cb_of", None)
        if owner is not None and not getattr(ax, "_cb_exact", False):
            # (a colorbar drawn in its own box (on the right): that box shorter by its extensions' room, at the ends
            # its view puts them now, as matplotlib's locator shrinks it)
            from matplotlib._axes_geometry import extend_ends
            parent, k = owner
            extend = parent._cbs[k].get("extend")
            x, y, w, h = ax._draw_rect()
            if extend not in (None, "neither"):
                lower, upper = extend_ends(ax, extend, True)
                n = 1 + 0.05 * (lower + upper)
                return p, (x, y + 0.05 * upper * h / n, w, h / n)
            return p, (x, y, w, h)
        return p, ax._draw_rect()

    def _frame(self):
        """This figure as one animation frame: (SVG body, description)."""
        return _drawn(False, lambda: render_frame(self._panels(), self._size[0] * 100, self._size[1] * 100, self._suptitle, getattr(self, "_markup", None), **self._suptitle_style()))

    def _predraw(self, live=True, dpi=None):
        """What matplotlib does as it draws, before the figure is: each FancyArrowPatch's points-to-pixels factor
        set for the renderer drawing it (dpi / 72: 1 for an SVG, the PNG's dpi over 72, the figure's on screen),
        then each text added with add_artist drawn (its draw(), which may place it now, the limits final) unless
        live is False."""
        k = (self.dpi if dpi is None else dpi) / 72.0
        for ax in self._drawn_axes():
            for p in ax._prims:
                patch = p.__dict__.get("_patch")
                if patch is not None and hasattr(patch, "_dpi_cor"):
                    patch._dpi_cor = k
        if live:
            # (those of the Axes shown, in the order they are drawn in)
            for ax in self._drawn_axes():
                for a in sorted(ax.__dict__.get("_live_artists", ()), key=lambda a: a.get_zorder()):
                    a.draw(None)

    def _patch_shown(self):
        # (Figure.patch.set_visible(False): no background, on screen or saved, as matplotlib's)
        p = self.__dict__.get("_patch_obj")
        return p is None or p.get_visible()

    def _svg(self, background=True, grow=True, raster=False, dpi=None):
        # (grow: a legend outside the figure widens it, as a notebook's inline figure; savefig's doesn't; raster:
        # drawn for a PNG, _drawn's)
        live = any(ax.__dict__.get("_live_artists") for ax in self._drawn_axes())
        # (with texts placed as they are drawn, the first drawing only finds the Axes' boxes: their draw() runs once,
        # in the second, as matplotlib draws each artist once a save)
        self._predraw(live=not live, dpi=dpi)
        self._recache_lines()
        for ax in self.axes:
            ax.__dict__.pop("_stale_view", None)  # (drawn: every view made, as matplotlib's draw)
        render = lambda: _drawn(raster, lambda: render_svg(
            self._panels(), self._size[0] * 100, self._size[1] * 100, self._suptitle, getattr(self, "_markup", None), grow, **self._suptitle_style()))
        svg = render()
        if live:
            # (texts placed as they are drawn (add_artist): placed again in the boxes the Axes were drawn in, and
            # the figure drawn again with them there)
            boxes = _re.findall(r'<g class="sb-panel"[^>]*data-box="([^"]*)"', svg)
            for ax, b in zip(self._drawn_axes(), boxes):
                ax.__dict__["_drawn_box"] = tuple(float(v) for v in b.split())
            try:
                self._predraw(dpi=dpi)
                svg = render()
            finally:
                for ax in self.axes:
                    ax.__dict__.pop("_drawn_box", None)
        # (a facecolor the program gave, or set in rcParams, colors the
        # figure as matplotlib's; otherwise it is the page's background)
        if background and self._facecolor_given and self._patch_shown():
            css = _css_color(self._facecolor)
            if css != "none":
                svg = _svg_background(svg, css, self._size[0] * 100, self._size[1] * 100)
        return svg

    def _tight_svg(self, svg, dpi, pad):
        """savefig's bbox_inches="tight": the drawing (svg, drawn with grow, so that a legend outside the figure is in
        it) cut to what it draws and its Axes' boxes, padded by `pad` inches; the SVG, its size in inches and its
        corner. What it draws is found from the drawing itself, rasterized on a transparent background over three
        times its area and around each text placed beyond that (text outside the figure counts, as matplotlib's
        artists do): coarsely within a pixel budget, then at `dpi` within what the coarse pass found."""
        head, rest = svg.split(">", 1)
        vx, vy, vw, vh = (float(v) for v in _re.search(r'viewBox="([^"]*)"', head).group(1).split())
        dpi = float(dpi)
        # (the ink measured without the annotations that declare their box (data-tight), added below, and without
        # the artists made with in_layout=False, as matplotlib's tight box)
        measured = _re.sub(r'<g data-tight="[^"]*">.*?<!--/tight--></g>', "", svg, flags=_re.S)
        measured = _re.sub(r'<g data-nolayout="1">.*?<!--/nolayout--></g>', "", measured, flags=_re.S)
        boxes = _ink_outside(measured, vx - vw, vy - vh, 3 * vw, 3 * vh, dpi)
        box = _ink_box(measured, vx - vw, vy - vh, 3 * vw, 3 * vh, dpi)
        if box is not None and box[4] > 100.0 / dpi:
            fine = _ink_box(measured, box[0] - 2 * box[4], box[1] - 2 * box[4], box[2] - box[0] + 4 * box[4],
                            box[3] - box[1] + 4 * box[4], dpi)
            box = fine or box
        if box is not None:
            boxes.append(box[:4])
        # (an annotation with an arrow: the box it declares, as matplotlib measures it, not its ink; none for one of
        # no width or height; one past what a picture could hold left out)
        for m in _re.finditer(r'<g data-tight="([^"]*)">', svg):
            if m.group(1) != "none":
                b = tuple(float(v) for v in m.group(1).split())
                if max(b[2] - b[0], b[3] - b[1]) < 2 ** 23:
                    boxes.append(b)
        # (each Axes' box counts, drawn or not, as matplotlib's Axes.get_tightbbox)
        for m in _re.finditer(r'<g class="sb-panel"[^>]*data-box="([^"]*)"', svg):
            x, y, w, h = (float(v) for v in m.group(1).split())
            boxes.append((x, y, x + w, y + h))
        if not boxes:
            boxes = [(vx, vy, vx + vw, vy + vh)]
        x0, y0 = min(b[0] for b in boxes), min(b[1] for b in boxes)
        x1, y1 = max(b[2] for b in boxes), max(b[3] for b in boxes)
        p = pad * 100
        w, h = x1 - x0 + 2 * p, y1 - y0 + 2 * p
        if not (math.isfinite(w) and math.isfinite(h)):
            raise ValueError("figure size must be positive finite not [%s %s]" % (_svg_num(w / 100), _svg_num(h / 100)))
        # (a pad that turns the box inside out: its other corner, as matplotlib's padded box is drawn)
        x0, y0, w, h = min(x0 - p, x1 + p), min(y0 - p, y1 + p), abs(w), abs(h)
        # (whole pixels at the dpi: a box of n pixels is n pixels, not one less by rounding)
        nw, nh = round(w * dpi / 100.0), round(h * dpi / 100.0)
        w, h = (nw * 100.0 / dpi, nh * 100.0 / dpi) if nw and nh else (w, h)
        head = _re.sub(r'viewBox="[^"]*"', 'viewBox="%s %s %s %s"' % (_svg_num(x0), _svg_num(y0), _svg_num(w), _svg_num(h)), head, 1)
        head = _re.sub(r' width="[^"]*"', ' width="%s"' % _svg_num(w), head, 1)
        head = _re.sub(r' height="[^"]*"', ' height="%s"' % _svg_num(h), head, 1)
        return head + ">" + rest, (w / 100.0, h / 100.0), (x0, y0)

    def _sagebrush_svg_(self):
        anim = getattr(self, "_animation", None)
        if anim is not None:  # a figure being animated shows its animation
            return anim._repr_svg_()
        return self._svg()

    # (shown as figure_mode() says, lib/_graphics.py: an SVG, or a PNG at twice the dpi; an animation always as its
    # animated SVG)
    def _repr_svg_(self):
        if getattr(self, "_animation", None) is not None:
            return self._sagebrush_svg_()
        return _InlineFigure._repr_svg_(self)

    def _repr_png_(self):
        if getattr(self, "_animation", None) is not None:
            return None
        return _InlineFigure._repr_png_(self)

    def _sagebrush_png_(self, scale):
        # (for the notebook's display: a glyph the font lacks raises, and the figure is shown as its SVG
        # (lib/_graphics.py _plan_of), where a savefig of the user's warns, lib/_png.py _STRICT)
        import _png
        old_strict, _png._STRICT[0] = _png._STRICT[0], True
        try:
            return self._sagebrush_png_drawn(scale)
        finally:
            _png._STRICT[0] = old_strict

    def _sagebrush_png_drawn(self, scale):
        import io
        b = io.BytesIO()
        # (rcParams["savefig.bbox"] "tight": the figure cut to what it draws, a legend outside it included, as
        # matplotlib's inline figure is; shown at its own size, its pixels over the scale)
        if rcParams.get("savefig.bbox") == "tight":
            self.savefig(b, format="png", dpi=self.dpi * scale)
            png = b.getvalue()
            return png, (int.from_bytes(png[16:20], "big") / scale, int.from_bytes(png[20:24], "big") / scale)
        old = rcParams.get("savefig.bbox")
        rcParams["savefig.bbox"] = None
        try:
            self.savefig(b, format="png", dpi=self.dpi * scale)
        finally:
            rcParams["savefig.bbox"] = old
        return b.getvalue(), (self._size[0] * self.dpi, self._size[1] * self.dpi)

    def description(self):
        return describe_svg(self._svg())

    def _recache_lines(self):
        # (a draw remakes each line's processed data, as matplotlib's recache when drawing: a coordinate set since
        # is read afresh after it)
        for ax in self._drawn_axes():
            for p in getattr(ax, "_prims", ()):
                if getattr(p, "_stale", None):
                    p._proc, p._stale = None, set()
                Line2D(p)._check_drawable()
                # (a scatter's buffer alpha read again, as matplotlib's drawing reads its alpha array; a hidden one
                # isn't drawn, so not read)
                if getattr(p, "_on_draw", None) is not None and not p.options.get("hidden"):
                    p._on_draw()

    def savefig(self, fname, *, transparent=None, dpi=None, format=None, metadata=None, bbox_inches=None,
                pad_inches=None, facecolor=None, edgecolor=None, **kw):
        """The figure as a PNG (the default, as in matplotlib: rcParams
        "savefig.format") or SVG file, by `format` or the file name's
        extension; a name without one gets ".png"."""
        if kw:
            raise NotImplementedError("savefig: %s %s not implemented in Sagebrush"
                                      % (", ".join(sorted(kw)), "is" if len(kw) == 1 else "are"))
        if bbox_inches is None:
            bbox_inches = rcParams.get("savefig.bbox")
        if bbox_inches is not None and bbox_inches != "tight":
            raise NotImplementedError("savefig: bbox_inches=%r is not implemented in Sagebrush" % (bbox_inches,))
        tight = bbox_inches == "tight"
        if tight:
            if pad_inches is None or pad_inches == "layout":
                pad_inches = rcParams.get("savefig.pad_inches", 0.1)
            pad_inches = float(pad_inches)
        if format is None:
            if hasattr(type(fname), "__fspath__"):
                fname = os.fspath(fname)
            if isinstance(fname, str):
                format = os.path.splitext(fname)[1][1:]
            if format is None or format == "":
                format = rcParams.get("savefig.format", "png")
                if isinstance(fname, str):
                    fname = fname.rstrip(".") + "." + format
        format = format.lower()
        if format not in _SAVE_FORMATS:
            raise ValueError("Format %r is not supported (supported formats: %s)" % (format, ", ".join(sorted(_SAVE_FORMATS))))
        if format not in ("png", "svg"):
            # (the file name's suffix says which format: name the two that work, so the fix is one edit)
            raise NotImplementedError("savefig: Sagebrush saves PNG and SVG files, not %s; save it as .png or .svg "
                                      "instead (for example savefig('figure.png'))" % format)
        # the background, as matplotlib's: transparent=True makes the figure's
        # default facecolor "none" (an explicit one still applies) and leaves
        # the axes without their (white) patches
        if transparent is None:
            transparent = rcParams.get("savefig.transparent", False)
        self._no_faces = bool(transparent)
        try:
            self._save(fname, format, transparent, facecolor, tight, pad_inches, dpi, metadata)
        finally:
            self._no_faces = False

    def _save(self, fname, format, transparent, facecolor, tight, pad_inches, dpi, metadata):
        given = facecolor is not None
        if facecolor is None:
            facecolor = "none" if transparent else rcParams.get("savefig.facecolor", "auto")
        pobj = self.__dict__.get("_patch_obj")
        named = facecolor if isinstance(facecolor, str) else None  # (a color may be an array)
        if named == "auto":
            facecolor = self._facecolor
            given = given or self._facecolor_given
        elif pobj is not None and named != "none" and (pobj.get_alpha() is not None or not pobj.get_fill()):
            # (an explicit or rcParams' savefig.facecolor is set on the patch, as matplotlib's savefig does: under
            # its alpha, and no face when it isn't filled)
            from matplotlib.colors import to_rgba
            facecolor = to_rgba(facecolor, 0 if not pobj.get_fill() else pobj.get_alpha())
            given = True
        if not self._patch_shown():
            facecolor = "none"  # (the figure's patch hidden: a transparent background, whatever color, as matplotlib's)
        elif not (isinstance(facecolor, str) and facecolor == "none"):
            from matplotlib.colors import to_rgba
            if to_rgba(facecolor)[3] == 0:
                facecolor = "none"  # (a face of alpha 0: no background, a transparent white PNG as matplotlib's)
        background = _css_color(facecolor)
        if format == "svg":
            if metadata is not None:
                raise NotImplementedError("savefig: metadata for SVG is not implemented in Sagebrush")
            # (savefig's own background: the one asked for, or none)
            svg = self._svg(background=False, grow=tight, dpi=72.0)  # (the SVG renderer's 72 dpi, as matplotlib's)
            w, h, x0, y0 = self._size[0] * 100, self._size[1] * 100, 0, 0
            if tight:
                svg, (w, h), (x0, y0) = self._tight_svg(svg, self.dpi, pad_inches)
                w, h = w * 100, h * 100
            if given and background != "none":
                svg = _svg_background(svg, background, w, h, x0, y0)
            _write(fname, svg, text=True)
            return
        if dpi is None:
            dpi = rcParams.get("savefig.dpi", "figure")
        if dpi == "figure":
            dpi = self._original_dpi  # (the one it was made with, whatever set_dpi set since, as matplotlib's)
        dpi = float(dpi)
        # (the pixel marker ',' is one pixel of this PNG: 100 / dpi SVG units)
        old = _pixel_size(100.0 / dpi) if dpi > 0 and math.isfinite(dpi) else None
        try:
            svg = self._svg(background=False, grow=tight, raster=True, dpi=dpi if dpi > 0 and math.isfinite(dpi) else None)
        finally:
            if old is not None:
                _pixel_size(old)
        if not transparent:
            svg = _axes_patches(svg, self._drawn_axes())
        size = self._size
        if tight:
            svg, size, _ = self._tight_svg(svg, dpi, pad_inches)
            # (its whole pixels: int(), as the PNG's size is taken, of a size just past them)
            size = tuple((round(v * dpi) + 0.5) / dpi if round(v * dpi) else v for v in size)
        text = {"Software": "Sagebrush"}
        for k, v in (metadata or {}).items():
            if v is None:
                text.pop(k, None)
            else:
                text[k] = v
        import _png
        # (a figure less than a pixel wide or high, a zero size included: matplotlib's Agg error)
        if dpi > 0 and math.isfinite(dpi) and (int(min(size[0] * dpi, 1.0)) == 0 or int(min(size[1] * dpi, 1.0)) == 0):
            raise ValueError("cannot write empty image")
        png = _png.figure_png(svg, size[0], size[1], dpi, None if background == "none" else background, list(text.items()))
        _write(fname, png)

    def show(self):
        _show(self, "figure")

    def clear(self):
        self.axes = []
        self._ca = None
        self._gci = None
        self.legends = []
        if self._suptitle_text is not None:
            self._suptitle_text._release()
        self._suptitle = self._suptitle_text = None

    clf = clear


builtin_range = range

# savefig's formats: matplotlib's (the ones other than PNG and SVG raise
# NotImplementedError)
_SAVE_FORMATS = ("avif", "eps", "gif", "jpeg", "jpg", "pdf", "pgf", "png", "ps", "raw", "rgba", "svg", "svgz", "tif",
                 "tiff", "webp")


def _figure_patch_class():
    """Figure.patch's class, a matplotlib.patches.Rectangle (made once, patches imports this module)."""
    cls = globals().get("_FIGURE_PATCH_CLASS")
    if cls is not None:
        return cls
    from matplotlib.patches import Rectangle as _Rect
    from matplotlib.colors import to_rgba
    from numbers import Real

    class Rectangle(_Rect):
        """Figure.patch: the figure's background rectangle, its face the figure's facecolor (set_facecolor,
        set_alpha), set_visible(False) a transparent background, as matplotlib's; its colors kept as given (a
        list copied), the alpha applied to face and edge when read, None restoring their own; its edge
        (figure.edgecolor or the figure's edgecolor=, linewidth 0 as matplotlib's) kept, not drawn."""

        def __init__(self, fig, face, edge):
            self._fig, self._alpha_set, self._visible, self._fill_on = fig, None, True, True
            # (each color read as it is given (an RGBA tuple: a list changed later, or 'C0' under a later color
            # cycle, doesn't change it), its own alpha kept for set_alpha(None))
            self._face_spec, self._edge_spec = self._spec(face), self._spec(edge)

        def __repr__(self):
            return "Rectangle(xy=(0, 0), width=1, height=1, angle=0)"

        __str__ = __repr__

        def get_xy(self):
            return (0, 0)

        def get_width(self):
            return 1

        def get_height(self):
            return 1

        def set_fill(self, b):
            # (not filled: no face, a transparent background, as matplotlib's)
            self._fill_on = bool(b)
            self._sync()

        def get_fill(self):
            return self._fill_on

        @staticmethod
        def _spec(c):
            # (a name kept as given ('none' transparent under any alpha), a 'C<n>' read from the color cycle now, a
            # sequence copied: what the getters read with the alpha, as matplotlib's)
            import re as _re
            if isinstance(c, str):
                return to_rgba(c) if _re.fullmatch(r"C\d+", c) else c
            return tuple(c) if hasattr(c, "__iter__") else c

        def _sync(self):
            # (the figure draws and saves its facecolor: the face as read)
            self._fig._facecolor = self.get_facecolor()
            self._fig._facecolor_given = True

        def set_facecolor(self, color):
            if color is None:
                color = rcParams["patch.facecolor"]  # (matplotlib's default patch face, C0)
            to_rgba(color)  # (an invalid one is matplotlib's ValueError)
            self._face_spec = self._spec(color)
            self._sync()

        set_fc = set_facecolor

        def get_facecolor(self):
            if not self._fill_on:
                return to_rgba(self._face_spec, 0)
            return to_rgba(self._face_spec, self._alpha_set)

        get_fc = get_facecolor

        def set_edgecolor(self, color):
            if color is None:
                color = "none"  # (matplotlib's: transparent black)
            to_rgba(color)
            self._edge_spec = self._spec(color)

        set_ec = set_edgecolor

        def get_edgecolor(self):
            return to_rgba(self._edge_spec, self._alpha_set)

        get_ec = get_edgecolor

        def set_color(self, color):
            self.set_facecolor(color)
            self.set_edgecolor(color)

        def set_alpha(self, alpha):
            if alpha is not None and not isinstance(alpha, Real):
                raise TypeError("alpha must be numeric or None, not %s" % type(alpha))
            if alpha is not None and not 0 <= alpha <= 1:
                raise ValueError("alpha (%s) is outside 0-1 range" % alpha)
            self._alpha_set = None if alpha is None else float(alpha)
            self._sync()

        def get_alpha(self):
            return self._alpha_set

        def get_linewidth(self):
            return 0.0

        def set_linewidth(self, w):
            if w:
                raise NotImplementedError("Figure.patch.set_linewidth: a figure edge is not drawn by sagebrush's matplotlib")

        def set_visible(self, b):
            self._visible = bool(b)

        def get_visible(self):
            return self._visible

    globals()["_FIGURE_PATCH_CLASS"] = Rectangle
    return Rectangle


def _css_color(color):
    """savefig's facecolor as "none" or "#rrggbbaa", from matplotlib's
    to_rgba (names, "#rrggbb[aa]", "C1", gray levels, RGB(A) tuples in [0, 1]
    whose nan is 0; anything else its ValueError), the alpha kept exactly.
    Only this canonical form reaches the SVG and the PNG module."""
    if isinstance(color, str) and color.lower() == "none":
        return "none"
    rgba = _to_rgba(color)
    return "#" + "".join("%02x" % int((0.0 if v != v else float(v)) * 255 + 0.5) for v in rgba)


def _svg_background(svg, css, w, h, x=0, y=0):
    """The figure's SVG on a rectangle of a color (an explicit facecolor,
    as _css_color makes it: fill and fill-opacity, numbers only), at (x, y)
    (a tight figure's corner)."""
    import re
    if not re.fullmatch(r"#[0-9a-f]{8}", css):
        raise ValueError("Invalid RGBA argument: %r" % (css,))
    i = svg.index(">", svg.index("<svg")) + 1
    rect = '<rect x="%s" y="%s" width="%s" height="%s" fill="%s"%s/>' % (
        _svg_num(x), _svg_num(y), float(w), float(h), css[:7], ' fill-opacity="%s"' % round(int(css[7:], 16) / 255, 4) if css[7:] != "ff" else "")
    return svg[:i] + rect + svg[i:]


# (the most pixels the tight box's search rasterizes at once)
_INK_PIXELS = 1 << 22


def _ink_outside(svg, x, y, w, h, dpi):
    """The boxes (x0, y0, x1, y1) of the ink of each text drawn beyond the region (x, y, w, h), as _ink_box finds it:
    a square around each such text, wide enough for it in any direction (rotated too) at its font size (the
    drawing's largest for a text without one, or with parts); squares that overlap grouped in one sweep, each group
    rasterized alone (its texts on the drawing's root, without what else it draws), all the groups within one pixel
    budget (_INK_PIXELS, the dpi lowered for all as it needs). A text a group's resolution leaves under a pixel
    high counts as its square, a box too large rather than a text lost. A text in a clipped group (an Axes') is
    within its clip, so not beyond the region."""
    import heapq
    sizes = [float(v) for v in _re.findall(r'font-size="([0-9.eE+-]+)"', svg)]
    fs = max([v for v in sizes if math.isfinite(v)] + [11.0])
    texts, clipped = [], []
    for m in _re.finditer(r'<g\b([^>]*)>|</g>|<text\b([^>]*)>(.*?)</text>', svg, _re.S):
        tag = m.group(0)
        if tag.startswith("</g"):
            if clipped:
                clipped.pop()
            continue
        if tag.startswith("<g"):
            clipped.append("clip-path=" in m.group(1) or (bool(clipped) and clipped[-1]))
            continue
        if clipped and clipped[-1]:
            continue
        attrs, body = m.group(2), m.group(3)
        ax, ay = _re.search(r'\bx="([^"]*)"', attrs), _re.search(r'\by="([^"]*)"', attrs)
        try:
            tx, ty = float(ax.group(1)), float(ay.group(1))
        except (AttributeError, ValueError):
            continue
        own = _re.search(r'font-size="([0-9.eE+-]+)"', attrs)
        size = float(own.group(1)) if own and "<" not in body else fs
        r = size * (len(_re.sub(r'<[^>]*>|&[^;]*;', "x", body)) + 2)
        if not (math.isfinite(tx) and math.isfinite(ty) and math.isfinite(r)) or \
                (x <= tx - r and tx + r <= x + w and y <= ty - r and ty + r <= y + h):
            continue
        # (drawn alone: its own font size, or the largest, given it, as the groups it inherited one from are left)
        el = tag if own else tag.replace("<text", '<text font-size="%s"' % _svg_num(fs), 1)  # (tag: the whole element)
        texts.append((tx - r, ty - r, tx + r, ty + r, el, size))
    if not texts:
        return []
    # (one sweep along x: each square joined to those it overlaps of the ones still open there)
    n = len(texts)
    parent = list(range(n))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    open_ = []
    for i in sorted(range(n), key=lambda i: texts[i][0]):
        b = texts[i]
        while open_ and open_[0][0] < b[0]:
            heapq.heappop(open_)
        for _, j in open_:
            c = texts[j]
            if b[1] <= c[3] and c[1] <= b[3]:
                parent[find(i)] = find(j)
        heapq.heappush(open_, (b[2], i))
    groups = {}
    for i in range(n):
        groups.setdefault(find(i), []).append(i)
    head = svg[:svg.index(">", svg.index("<svg")) + 1]
    out, areas = [], []
    regions = []
    for members in groups.values():
        g = [min(texts[i][0] for i in members), min(texts[i][1] for i in members),
             max(texts[i][2] for i in members), max(texts[i][3] for i in members)]
        regions.append((g, members))
        areas.append((g[2] - g[0]) * (g[3] - g[1]))
    # (one budget for all the groups: the resolution the dpi, or lower for all)
    k = min(dpi / 100.0, math.sqrt(_INK_PIXELS / max(sum(areas), 1e-300)))
    found = []
    for (g, members), _a in zip(regions, areas):
        small = [i for i in members if texts[i][5] * k < 1]
        for i in small:
            out.append(texts[i][:4])
        drawn = [i for i in members if texts[i][5] * k >= 1]
        if not drawn:
            continue
        part = head + "".join(texts[i][4] for i in drawn) + "</svg>"
        box = _ink_box(part, g[0], g[1], g[2] - g[0], g[3] - g[1], 100.0 * k)
        if box is not None:
            found.append((part, box))
    # (then each group's ink again at the dpi, or as near it as one budget for all of them allows)
    fine_areas = [(b[2] - b[0] + 4 * b[4]) * (b[3] - b[1] + 4 * b[4]) for _, b in found]
    k2 = min(dpi / 100.0, math.sqrt(_INK_PIXELS / max(sum(fine_areas), 1e-300)))
    for part, b in found:
        fine = _ink_box(part, b[0] - 2 * b[4], b[1] - 2 * b[4], b[2] - b[0] + 4 * b[4], b[3] - b[1] + 4 * b[4],
                        100.0 * k2) if b[4] > 1 / k2 else None
        out.append((fine or b)[:4])
    return out


def _ink_box(svg, x, y, w, h, dpi):
    """The box (x0, y0, x1, y1, pixel) in SVG units of every pixel with ink in the region (x, y, w, h) of the
    drawing, rasterized at dpi, or as near it as _INK_PIXELS allows, on a transparent background (a character the
    rasterizer lacks drawn as nothing); None for no ink."""
    import io
    import numpy as np
    import _sbraster
    from _graphics import unshift_text
    from matplotlib import image
    if not (w > 0 and h > 0 and math.isfinite(w) and math.isfinite(h) and math.isfinite(x) and math.isfinite(y)):
        return None
    # (the resolution lowered until its pixels, a whole one more on each side, fit the budget)
    k = min(dpi / 100.0, (math.sqrt(_INK_PIXELS) - 1) / math.sqrt(w * h), 16383.0 / max(w, h))
    pw, ph = int(w * k) + 1, int(h * k) + 1
    while pw * ph > _INK_PIXELS or pw > 16384 or ph > 16384:
        k *= 0.99
        pw, ph = int(w * k) + 1, int(h * k) + 1
    if k <= 0:
        return None
    region = _re.sub(r'viewBox="[^"]*"', 'viewBox="%s %s %s %s"' % (_svg_num(x), _svg_num(y), _svg_num(pw / k), _svg_num(ph / k)), svg, 1)
    region = _re.sub(r' width="[^"]*"', ' width="%s"' % _svg_num(pw / k), region, 1)
    region = _re.sub(r' height="[^"]*"', ' height="%s"' % _svg_num(ph / k), region, 1)
    png, _missing = _sbraster.render(unshift_text(region), k, pw, ph, None, float(dpi), [])
    alpha = image.imread(io.BytesIO(png))[..., 3] > 0
    rows, cols = np.nonzero(alpha.any(axis=1))[0], np.nonzero(alpha.any(axis=0))[0]
    if rows.size == 0:
        return None
    return (x + cols[0] / k, y + rows[0] / k, x + (cols[-1] + 1) / k, y + (rows[-1] + 1) / k, 1 / k)


def _axes_patches(svg, axes):
    """The figure's SVG with matplotlib's white axes patches, under each
    axes' content (its panel's box; none for axis('off'))."""
    import re
    out, pos, k = [], 0, 0
    for m in re.finditer(r'<g class="sb-panel"[^>]*data-box="([^"]*)"[^>]*>', svg):
        ax = axes[k] if k < len(axes) else None
        k += 1
        out.append(svg[pos:m.end()])
        pos = m.end()
        # (of twins (twinx) the lowest one's patch, under both)
        # (nor one with frameon off, or with a background color of its own, drawn by its panel, 'none' included)
        if ax is not None and ax._opts.get("axes", True) and ax._has_patch() \
                and "_facecolor_rgba" not in ax.__dict__:
            x, y, w, h = m.group(1).split()
            out.append('<rect x="%s" y="%s" width="%s" height="%s" fill="#ffffff" stroke="none"/>' % (x, y, w, h))
    out.append(svg[pos:])
    return "".join(out)


def _write(fname, data, text=False):
    """data (str for an SVG) written to a file name or file object; text
    goes to a binary file object as UTF-8, as matplotlib's SVG does."""
    if hasattr(fname, "write"):
        if text:
            try:
                fname.write(data)
            except TypeError:
                fname.write(data.encode("utf-8"))
        else:
            fname.write(data)
        return
    with open(fname, "w" if text else "wb") as f:
        f.write(data)


def _f32(v):
    """v rounded to float32, NumPy's float32 (back as a Python float)"""
    import struct
    try:
        return struct.unpack("f", struct.pack("f", v))[0]
    except OverflowError:
        return math.copysign(math.inf, v)


def _linspace_edges(lo, hi, n, kind=None):
    """NumPy's linspace(lo, hi, n + 1), the edges of n equal bins (ported from NumPy 2.5.1's linspace and
    histogram, BSD-3-Clause; NOTICE.md): i * ((hi - lo) / n) + lo, the last edge hi itself; refused, as NumPy's
    histogram refuses them, when two edges coincide.  For float32 data the edges are float32: every step in
    float32 from the data's own limits (kind "f32data"), or in double and then rounded (kind "f32range")"""
    r = _f32 if kind == "f32data" else float
    delta = r(hi - lo)
    step = r(delta / n)
    if step == 0:
        edges = [r(r(r(i / n) * delta) + lo) for i in builtin_range(n + 1)]
    else:
        edges = [r(r(i * step) + lo) for i in builtin_range(n + 1)]
    edges[-1] = hi
    if kind is not None:
        edges = [_f32(e) for e in edges]
    if any(edges[i] >= edges[i + 1] for i in builtin_range(n)):
        raise ValueError("Too many bins for data range. Cannot create %d finite-sized bins." % n)
    return edges


def _uniform_bin(v, edges, n, lo, hi, kind=None):
    """the bin of v (lo <= v <= hi) among n equal bins, as NumPy's histogram finds it (ported from NumPy 2.5.1,
    BSD-3-Clause; NOTICE.md): the scaled offset truncated, hi in the last bin, then moved by one where it is
    within an ulp of an edge.  The offset is from the range's own ends (not the edges, whose first is NaN when
    hi - lo overflows), in float32 for float32 data from its own limits, from a float32 difference otherwise"""
    if kind == "f32data":
        f = _f32(_f32(_f32(v - lo) / _f32(hi - lo)) * n)
    elif kind == "f32range":
        f = _f32(v - _f32(lo)) / (hi - lo) * n
    elif kind == "f32ends":
        # (float64 data over float32 range ends: the ends' difference is float32's)
        f = (v - lo) / _f32(hi - lo) * n
    else:
        f = (v - lo) / (hi - lo) * n
    if not math.isfinite(f):
        # (NumPy's cast of a NaN or infinite index to an integer, the most negative one, then its indexing error)
        raise IndexError("index -9223372036854775808 is out of bounds for axis 0 with size %d" % (n + 1))
    k = int(f)
    if k == n:
        k -= 1
    if v < edges[k]:
        k -= 1
    if v >= edges[k + 1] and k != n - 1:
        k += 1
    return k


def _hist_weights(weights, n):
    """hist's weights, checked as matplotlib checks them against a sample of n values: their list, their kind
    ("i" integers, "f4" float32, "f8" doubles: the type NumPy sums them in) and, for integers, the wrap of their
    type (int8 to int64, unsigned too: NumPy's integer sums overflow); (None, None, None) without weights"""
    if weights is None:
        return None, None, None
    dt = getattr(weights, "dtype", None)
    nd = getattr(weights, "ndim", None)
    if nd == 0:
        raise TypeError("len() of unsized object")
    if dt is None and not hasattr(weights, "__len__"):
        raise TypeError("object of type '%s' has no len()" % type(weights).__name__)
    if nd is not None and nd >= 2:
        # (a 2-D array is datasets by column, as matplotlib reads it: one column is this sample's weights)
        if nd != 2 or weights.shape[1] != 1:
            raise ValueError("weights should have the same shape as x")
        weights = weights.ravel()
    vals = weights.tolist() if hasattr(weights, "tolist") else weights
    if dt is None and len(vals) == 1 and isinstance(vals[0], (list, tuple)):
        vals = vals[0]  # (one dataset's weights in a list, as matplotlib takes them)
    if len(vals) != n:
        raise ValueError("weights should have the same shape as x")
    name = str(dt) if dt is not None else None
    if name is None and vals and all(str(getattr(w, "dtype", "")) == "float32" for w in vals):
        name = "float32"  # (a list of float32 scalars is a float32 array to NumPy)
    if name is None and vals and all(isinstance(w, int) for w in vals):
        # (Python integers as NumPy types them: each one int64 if it fits, else uint64, else an exact object; the
        # array int64 or uint64 when all of them are, objects when one is, else float64, int64 and uint64's promotion)
        lo_w, hi_w = min(vals), max(vals)
        if -(1 << 63) <= lo_w and hi_w < (1 << 63):
            name = "int64"
        elif lo_w >= (1 << 63) and hi_w < (1 << 64):
            name = "uint64"
        elif hi_w >= (1 << 64) or lo_w < -(1 << 63):
            name = "object"
    if name == "object" and vals and all(isinstance(w, int) for w in vals):
        def exact(v):
            return v
        exact.total = exact
        return [int(w) for w in vals], "i", exact
    if name is not None and (name.startswith(("int", "uint")) or name == "bool"):
        bits = 8 if name == "bool" else int("".join(c for c in name if c.isdigit()) or 64)
        signed = name.startswith("int")

        def wrapper(bits):
            m = 1 << bits

            def wrap(v):
                v %= m
                return v - m if signed and v >= m >> 1 else v
            return wrap
        wrap = wrapper(bits)
        # (a sum of the counts, as NumPy's: in 64 bits for a narrower integer type, signed or not as the type is)
        wrap.total = wrapper(64)
        return [int(w) for w in vals], "i", wrap
    kind = "f4" if name == "float32" else "f8"
    if not all(type(w) is float for w in vals):
        vals = [float(w) for w in vals]
    return vals, kind, None


def _hist_is_f32(x):
    """x float32 data as NumPy takes it: a float32 array, or a list of float32 scalars"""
    return str(getattr(x, "dtype", "")) == "float32" or isinstance(x, (list, tuple)) and bool(x) and all(
        str(getattr(v, "dtype", "")) == "float32" for v in x)


def _hist_datasets(x):
    """hist's datasets as matplotlib's _reshape_2D finds them: a 2-D array's columns, a list's items when any of
    them is a sequence (a number among them a dataset of one); None for one flat dataset"""
    nd = getattr(x, "ndim", None)
    if nd is not None:
        if nd == 2:
            return [x[:, i] for i in builtin_range(x.shape[1])]
        return None
    def seq(v):
        # (a dataset when it has a dimension, as np.ndim finds it: a 0-d array is a number)
        nd = getattr(v, "ndim", None)
        return nd >= 1 if nd is not None else hasattr(v, "__len__") and not isinstance(v, str)
    if isinstance(x, (list, tuple)) and any(seq(v) for v in x):
        return [v if seq(v) else [v] for v in x]
    return None


def _color_like(c):
    """c one color (a name, or an RGB(A) tuple of numbers), not a list of them"""
    if isinstance(c, str):
        return True
    try:
        return len(c) in (3, 4) and all(isinstance(v, (int, float)) for v in c)
    except TypeError:
        return False


_hist_warned = {}  # (the registry of the warnings issued as np.histogram's)


def _hist_divide(nums, dens, numpy=False):
    """nums[i] / dens[i] as one NumPy float divide over an array: a zero divisor gives IEEE's inf or nan, and the
    division's "divide by zero" (a finite nonzero over 0), "overflow" (finite over finite past the largest double)
    and "invalid value" (0 over 0, inf over inf) are each reported once, in that order, under np.geterr(), as
    NumPy's ufunc reports them; numpy: the division is np.histogram's, so its warning comes from NumPy's module,
    else from matplotlib's own frame (its stacked density)"""
    out, div, over, inv = [], False, False, False
    for a, b in zip(nums, dens):
        if b:
            q = a / b
            out.append(q)
            if q != q and a == a and b == b:  # (inf over inf)
                inv = True
            elif math.isinf(q) and math.isfinite(a) and math.isfinite(b):
                over = True
        elif a != a or math.isinf(a):
            out.append(a * math.copysign(1.0, b))  # (an infinite or NaN a over zero raises no flag, as IEEE's)
        elif a == 0:
            out.append(math.nan)
            inv = True
        else:
            out.append(math.copysign(math.inf, a) * math.copysign(1.0, b))
            div = True
    for kind, flag, what in (("divide", div, "divide by zero"), ("over", over, "overflow"),
                             ("invalid", inv, "invalid value")):
        if flag:
            import numpy as np
            mode, msg = np.geterr()[kind], what + " encountered in divide"
            if mode == "raise":
                raise FloatingPointError(msg)
            if mode == "call":
                raise NameError("python callback specified for %s (in  divide) but no function found." % what)
            if mode == "log":
                raise NameError("log specified for %s (in divide) but no object with write method found." % what)
            if mode == "warn":
                import warnings
                if numpy:
                    # (from NumPy's histogram's own module and line, as NumPy 2.5.1 reports it)
                    import os
                    warnings.warn_explicit(msg, RuntimeWarning,
                                           os.path.join(os.path.dirname(np.__file__), "lib", "_histograms_impl.py"),
                                           897, module="numpy.lib._histograms_impl", registry=_hist_warned)
                else:
                    warnings.warn(msg, RuntimeWarning, stacklevel=2)  # (_hist_many's line in matplotlib)
            elif mode == "print":
                # (NumPy writes the line to the process' stderr, not to sys.stderr)
                import sys
                sys.__stderr__.write("Warning: %s\n" % msg)
    return out


def _pairwise_sum(vals, rnd):
    """NumPy's sum of an array (ported from NumPy 2.5.1's pairwise summation, BSD-3-Clause; NOTICE.md): under 8
    values added in order; up to 128 in eight running sums, combined in pairs, then the rest in order; beyond,
    the two halves (the first a multiple of 8 long) summed so and added; every addition rounded by rnd"""
    n = len(vals)
    if n < 8:
        res = rnd(0.0)
        for v in vals:
            res = rnd(res + v)
        return res
    if n <= 128:
        r = [rnd(v) for v in vals[:8]]
        i = 8
        while i < n - n % 8:
            r = [rnd(r[j] + vals[i + j]) for j in builtin_range(8)]
            i += 8
        res = rnd(rnd(rnd(r[0] + r[1]) + rnd(r[2] + r[3])) + rnd(rnd(r[4] + r[5]) + rnd(r[6] + r[7])))
        for v in vals[i:]:
            res = rnd(res + v)
        return res
    n2 = n // 2
    n2 -= n2 % 8
    return rnd(_pairwise_sum(vals[:n2], rnd) + _pairwise_sum(vals[n2:], rnd))


def _hist_cumulative_sums(data, ws, kind, wrap, edges):
    """NumPy's histogram of weights over explicit edges: in blocks of 65536 values, the values sorted (a NaN
    last), their weights' running sums (in float32 for float32 weights, wrapping integers' type), each edge's sum
    found (the last edge inclusive) and added up, the bins the differences of the edges' sums.  (Equal values
    stay in the order given; NumPy's sort leaves them in no set order, which its sums can show only when
    weights cancel to the last digit.)"""
    import bisect
    if kind == "i":
        rnd, zero = wrap, 0
    else:
        rnd, zero = (_f32 if kind == "f4" else (lambda v: v)), 0.0
    cum = [zero] * len(edges)
    block = 65536
    for b in builtin_range(0, len(data), block):
        pairs = [(float(data[i]), ws[i]) for i in builtin_range(b, min(b + block, len(data)))]
        pairs.sort(key=lambda p: (p[0] != p[0], p[0] if p[0] == p[0] else 0.0))
        nan_at = next((k for k, p in enumerate(pairs) if p[0] != p[0]), len(pairs))
        run, acc = [zero], zero
        for _, w in pairs:
            acc = rnd(acc + w)
            run.append(acc)
        finite = [p[0] for p in pairs[:nan_at]]
        for j, e in enumerate(edges):
            k = bisect.bisect_right(finite, e) if j == len(edges) - 1 else bisect.bisect_left(finite, e)
            cum[j] = rnd(cum[j] + run[k])
    return [rnd(cum[j + 1] - cum[j]) for j in builtin_range(len(edges) - 1)]


def _hist_block_sums(data, ws, kind, wrap, nb, place):
    """NumPy's histogram of weights over a bin count: in blocks of 65536 values, each bin's weights summed in
    doubles (its bincount), then added into counts of the weights' type (float32 rounded, integers wrapped);
    place(v) is a value's bin, or None outside"""
    if kind == "i":
        # (NumPy's block of doubles cast to the integers' type, truncated, then added exactly)
        rnd, zero = None, 0
    else:
        rnd, zero = (_f32 if kind == "f4" else (lambda v: v)), 0.0
    counts = [zero] * nb
    block = 65536
    for b in builtin_range(0, len(data), block):
        bc = [0.0] * nb
        for i in builtin_range(b, min(b + block, len(data))):
            k = place(data[i])
            if k is not None:
                bc[k] += ws[i]
        if kind == "i":
            counts = [wrap(counts[k] + int(bc[k])) for k in builtin_range(nb)]
        else:
            counts = [rnd(counts[k] + bc[k]) for k in builtin_range(nb)]
    return counts


def _bisect(edges, v):
    lo, hi = 0, len(edges) - 1
    while hi - lo > 1:
        mid = (lo + hi) // 2
        if v < edges[mid]:
            hi = mid
        else:
            lo = mid
    return lo


# ---------------------------------------------------------------- the state machine

_figs = []
_cur = [None]


def figure(num=None, figsize=None, dpi=None, facecolor=None, *, clear=False, **kw):
    """A new figure, or the one num names (its number, its label or itself) made current again, as matplotlib's."""
    import warnings
    given = any(v is not None for v in (figsize, dpi, facecolor, *kw.values()))
    f = num if isinstance(num, Figure) else _figure_named(num)
    if f is None:
        label = num if isinstance(num, str) else ""
        if label == "all":
            warnings.warn("close('all') closes all existing figures.", UserWarning, stacklevel=2)
        n = max(get_fignums(), default=0) + 1 if num is None or label or num == "" else int(num)
        f = _figure_named(n) or Figure(figsize, dpi, facecolor, **({"edgecolor": kw["edgecolor"]} if kw.get("edgecolor") is not None else {}))
        f.number = n
        if label:
            f.set_label(label)
    elif given and f in _figs:
        warnings.warn("Ignoring specified arguments in this call because figure with num: %s already exists"
                      % (f.number if isinstance(num, Figure) else num), UserWarning, stacklevel=2)
    elif given:
        raise ValueError("You cannot pass figure properties when calling figure() with an existing Figure instance")
    elif f not in _figs:
        f.number = max(get_fignums(), default=0) + 1
    # (the current one last, as matplotlib keeps them: the one before it is current once it is closed)
    if f in _figs:
        _figs.remove(f)
    _figs.append(f)
    _cur[0] = f
    if clear and not isinstance(num, Figure):  # (a figure given: only made current, as matplotlib's)
        f.clear()
    return f


def _figure_named(num):
    """the open figure of this number or label, or None"""
    if num is None:
        return None
    if isinstance(num, str):  # (of two with one label, the lower number, as matplotlib's)
        return next((f for f in sorted(_figs, key=lambda f: f.number) if f.get_label() == num), None)
    n = int(num)
    return next((f for f in _figs if f.number == n), None)


def get_fignums():
    """The open figures' numbers, sorted."""
    return sorted(f.number for f in _figs)


def get_figlabels():
    """The open figures' labels, by number."""
    return [f.get_label() for f in sorted(_figs, key=lambda f: f.number)]


def fignum_exists(num):
    """Whether a figure of this number (or label) is open."""
    return num in get_fignums() if isinstance(num, int) else num in get_figlabels()


def gcf():
    if _cur[0] is None:
        figure()
    return _cur[0]


def gca():
    return gcf().gca()


def _share_mode(v, name):
    """subplots' sharex/sharey as one of 'all', 'row', 'col' and 'none' (a
    value not a string by its truth, as matplotlib's)"""
    if not isinstance(v, str):
        v = "all" if v else "none"
    if v not in ("all", "row", "col", "none"):
        raise ValueError("%r is not a valid value for %s. Supported values are 'all', 'row', 'col', 'none', False, True" % (v, name))
    return v


def subplots(nrows=1, ncols=1, figsize=None, sharex=False, sharey=False, squeeze=True, dpi=None, facecolor=None, *,
             width_ratios=None, height_ratios=None, subplot_kw=None, gridspec_kw=None, num=None, clear=False, **kw):
    if num is not None and not clear:
        if isinstance(num, Figure):
            raise ValueError("num %r cannot be a FigureBase instance. plt.subplots() is for creating new figures. "
                             "To add to an existing figure, use fig.subplots() instead." % (num,))
        if fignum_exists(num):
            raise ValueError("Figure %r already exists. Use plt.figure(%r) to get it or plt.close(%r) to close it. "
                             "Alternatively, pass 'clear=True' to subplots()." % (num, num, num))
    fig = figure(num, figsize=figsize, dpi=dpi, facecolor=facecolor, clear=clear, **kw)
    return fig, fig.subplots(nrows, ncols, sharex=sharex, sharey=sharey, squeeze=squeeze, width_ratios=width_ratios,
                             height_ratios=height_ratios, subplot_kw=subplot_kw, gridspec_kw=gridspec_kw)


def subplot(*args, **kw):
    """The Axes at a place of the current figure's grid, made current: one already there when no keyword is given, or
    when it was made with the same ones; else a new one (Figure.add_subplot)."""
    fig = gcf()
    if kw.get("polar"):
        _projection_class(dict(kw), "add_subplot")  # (its error)
    kw.pop("polar", None)
    place = fig._subplot_place(args or (1, 1, 1))
    for ax in fig.axes:
        # (one a colorbar took its room from in the grid has a place of its own since, as matplotlib's)
        if ax.__dict__.get("_subplot_at") != place or \
                any(g.get("use_gridspec", True) for g in getattr(ax, "_cbs", None) or ()):
            continue
        if kw:
            rest = dict(kw)
            cls = _projection_class(rest, "add_subplot")
            if ax._projection_init != (cls, rest):
                continue
        return fig._select(ax)
    return fig.add_subplot(place, **kw)


def _axes_options(ax, kw):
    """An Axes' constructor options, in the order matplotlib's Axes sets them whatever order they are given in:
    its label and box aspect, the Axes it shares an axis with, its background and frame, its scales (so that limits
    given with them are a log axis's), a 3-D one's view; then its other properties as given, through Axes.set, an
    unknown one its AttributeError."""
    rest, flat = dict(kw), getattr(ax, "name", None) != "3d"
    if not flat and "frameon" in rest:
        raise TypeError("matplotlib.axes._base._AxesBase.__init__() got multiple values for keyword argument 'frameon'")
    ax.set_label(rest.pop("label", ""))
    aspect = rest.pop("box_aspect", None)
    if aspect is not None:
        ax.set_box_aspect(aspect)
    for a in ("x", "y") if flat else ("x", "y", "z"):
        other = rest.pop("share" + a, None)
        if other is not None:
            getattr(ax, "share" + a)(other)
    color = rest.pop("facecolor", None)
    if color is not None:
        ax.set_facecolor(color)
    if "frameon" in rest:
        ax.set_frame_on(rest.pop("frameon"))
    for a in ("x", "y"):
        scale = rest.pop(a + "scale", None)
        if scale:
            getattr(ax, "set_%sscale" % a)(scale)
    if not flat:
        # (elev, azim and roll its view, the one view_init() goes back to)
        view = [rest.pop(k, None) for k in ("elev", "azim", "roll")]
        if any(v is not None for v in view):
            ax._view0 = tuple(d if v is None else v for v, d in zip(view, ax._view0))
            ax.view_init()
    ax.set(**rest)


def _projection_class(kw, where):
    """The Axes class projection= (or polar=True) asks for, taken out of kw: the rectilinear Axes, or
    mpl_toolkits.mplot3d's Axes3D for '3d'; another of matplotlib's projections raises NotImplementedError, a name
    matplotlib doesn't have its ValueError, and one that isn't a string (False, a number) its TypeError."""
    proj, polar = kw.pop("projection", None), kw.pop("polar", False)
    if polar:
        if proj not in (None, "polar"):
            raise ValueError("polar=%s, yet projection=%r. Only one of these arguments should be supplied." % (polar, proj))
        proj = "polar"
    if proj is not None and not isinstance(proj, str):
        # (False, a number, ...: matplotlib's TypeError; an object with _as_mpl_axes is a projection Sagebrush
        # doesn't draw)
        if hasattr(proj, "_as_mpl_axes"):
            raise NotImplementedError("%s(projection=%r): Sagebrush draws rectilinear and 3-D Axes only" % (where, proj))
        raise TypeError("projection must be a string, None or implement a _as_mpl_axes method, not %r" % (proj,))
    if proj in (None, "rectilinear"):
        return Axes
    if proj == "3d":
        from mpl_toolkits.mplot3d.axes3d import Axes3D
        return Axes3D
    if proj in ("polar", "aitoff", "hammer", "lambert", "mollweide"):
        raise NotImplementedError("%s(projection=%r): Sagebrush draws rectilinear and 3-D Axes only" % (where, proj))
    raise ValueError("%r is not a valid value for projection." % (proj,))


def axes(arg=None, **kw):
    """plt.axes(): new Axes filling the current figure, every call (as
    matplotlib's); plt.axes([left, bottom, width, height]) at that place
    (Figure.add_axes); an Axes made current. Keywords are Axes properties
    (xlim=, ylim=, xlabel=, title=, ...), set through Axes.set."""
    position = kw.pop("position", None)
    if isinstance(arg, Axes):
        # (its keywords ignored, as matplotlib's)
        fig = arg.figure
        figure(fig)
        return fig._select(arg)
    _projection_class(dict(kw), "plt.axes")  # (an error of its own names plt.axes)
    if arg is None:
        arg = position
    if arg is None:
        return gcf().add_subplot(**kw)
    if isinstance(arg, str) or len(arg) != 4:
        raise TypeError("plt.axes(rect): rect is [left, bottom, width, height], not %r" % (arg,))
    return gcf().add_axes(arg, **kw)


def sca(ax):
    """Make ax the current Axes, and its figure the current figure."""
    fig = ax.figure
    if ax not in fig.axes:
        raise ValueError("Axes has not been added yet")
    figure(fig)
    fig._ca = (ax, len(fig.axes))


def close(fig=None):
    if fig is not None and not isinstance(fig, (Figure, int, str)):
        raise TypeError("'fig' must be an instance of matplotlib.figure.Figure, int, str or None, not a %s" % type(fig).__name__)
    if fig is not None and not isinstance(fig, Figure) and fig != "all":
        fig = _figure_named(fig)
        if fig is None:
            return
    if fig is None or fig == "all":
        if fig == "all":
            _figs.clear()
        elif _cur[0] in _figs:
            _figs.remove(_cur[0])
        _cur[0] = _figs[-1] if _figs else None
        return
    if fig in _figs:
        _figs.remove(fig)
    if _cur[0] is fig:
        _cur[0] = _figs[-1] if _figs else None


def clf():
    gcf().clear()


def cla():
    gca().cla()


def show(*args, **kw):
    """Show every open figure (and close them)."""
    figs = list(_figs)
    _figs.clear()
    _cur[0] = None
    for f in figs:
        f.show()


def savefig(fname, **kw):
    gcf().savefig(fname, **kw)


def imread(fname, format=None):
    """matplotlib's imread, for PNG files (lib/_png.py)."""
    import _png
    return _png.read(fname, format)


def imsave(fname, arr, **kwargs):
    """matplotlib's imsave: an array saved as a PNG image (matplotlib.image.imsave)."""
    from matplotlib.image import imsave as _imsave
    return _imsave(fname, arr, **kwargs)


def _flush_figures(keep=()):
    """The notebook calls this after a cell: show figures it left open, as Jupyter does (those in keep stay open)."""
    figs = [f for f in _figs if f not in keep and f.axes and not getattr(getattr(f, "_animation", None), "_displayed", False)]
    _figs[:] = [f for f in _figs if f in keep]
    _cur[0] = _figs[-1] if _figs else None
    for f in figs:
        f.show()


def suptitle(s, **kw):
    return gcf().suptitle(s, **kw)


def figlegend(*args, **kwargs):
    """A legend of the current figure (Figure.legend), as matplotlib's."""
    return gcf().legend(*args, **kwargs)


def subplots_adjust(left=None, bottom=None, right=None, top=None, wspace=None, hspace=None):
    """The current figure's subplot parameters (Figure.subplots_adjust)."""
    gcf().subplots_adjust(left, bottom, right, top, wspace, hspace)


def tight_layout(**kw):
    """The current figure's tight_layout (Figure.tight_layout): pad=1.08, h_pad, w_pad, rect."""
    bad = [k for k in kw if k not in ("pad", "h_pad", "w_pad", "rect")]
    if bad:
        raise TypeError("tight_layout() got an unexpected keyword argument %r" % bad[0])
    gcf().tight_layout(**kw)


def ion():
    pass


def ioff():
    pass


def draw_if_interactive():
    """Nothing, as matplotlib's when not interactive: a figure is shown when the cell ends (or by show())."""
    return None


def draw():
    """Nothing to redraw now: a figure is drawn when it is shown or saved."""
    return None


def _scale_lims_kind(scale):
    """the default limits (nonsingular(-inf, inf)) of a scale's major locator, by kind"""
    return scale if scale in ("log", "logit") else "linear"


_SCALES = ("asinh", "function", "functionlog", "linear", "log", "logit", "symlog")


def _log_base(scale, kw, axis):
    # (a log axis here is base 10: its ticks are powers of 10; another base
    # would label them wrongly, so it is refused)
    if isinstance(scale, str) and scale not in _SCALES:
        import difflib
        near = difflib.get_close_matches(scale, _SCALES, cutoff=0.5)
        raise ValueError("%r is not a valid value for scale.%s" % (scale, "" if not near else " Did you mean%s: %s?" % (
            " one of" if len(near) > 1 else "", ", ".join(map(repr, near)))))
    b = kw.get("base", kw.get("base" + axis, 10))
    if scale == "log" and b != 10:
        raise NotImplementedError("a log %s axis of base %r is not supported by sagebrush's matplotlib (base 10 is)" % (axis, b))


def _forward(name):
    def f(*args, **kw):
        return getattr(gca(), name)(*args, **kw)
    f.__name__ = name
    return f


for _name in ("plot", "bar", "barh", "hist", "fill_between", "fill", "errorbar", "step", "stem", "quiver",
              "axhline", "axvline", "hlines", "vlines", "text", "annotate", "pie", "grid", "legend", "axis", "arrow",
              "table",
              "semilogx", "semilogy", "loglog"):
    globals()[_name] = _forward(_name)


def errorbar(*args, **kw):
    # (pyplot's errorbar names itself and counts without the Axes in its errors, as matplotlib's does)
    return gca().errorbar(*args, _eb_pyplot=True, **kw)


def hist(*args, **kw):
    # (pyplot's hist passes on its label=, None too, so data= names none, as matplotlib's)
    return gca().hist(*args, _pyplot=True, **kw)


def twinx(ax=None):
    return (ax if ax is not None else gca()).twinx()


def sci(im):
    """Make im the current image (what colorbar() uses without a mappable)."""
    gcf()._gci = im


def gci():
    """The current image: the last one pyplot's imshow, scatter or contourf made (or sci set), or None."""
    return getattr(gcf(), "_gci", None)


def _forward_sci(name):
    # (pyplot's imshow, scatter and contourf make their result the current image, as
    # matplotlib's do; the Axes methods do not)
    def f(*args, **kw):
        r = getattr(gca(), name)(*args, **kw)
        sci(r)
        return r
    f.__name__ = name
    return f


for _name in ("imshow", "scatter"):
    globals()[_name] = _forward_sci(_name)

title = _forward("set_title")
xlabel = _forward("set_xlabel")
ylabel = _forward("set_ylabel")
xscale = _forward("set_xscale")
yscale = _forward("set_yscale")


def xlim(*args, **kw):
    if not args and not kw:
        return gca().get_xlim()
    return gca().set_xlim(*args, **kw)


def ylim(*args, **kw):
    if not args and not kw:
        return gca().get_ylim()
    return gca().set_ylim(*args, **kw)


def xticks(ticks=None, labels=None, **kw):
    return _pyplot_ticks("x", ticks, labels, kw)


def yticks(ticks=None, labels=None, **kw):
    return _pyplot_ticks("y", ticks, labels, kw)


def _pyplot_ticks(a, ticks, labels, kw):
    # (matplotlib's: the ticks set, then their labels with the keywords, by set_xticklabels; without labels, the
    # keywords for the labels there are; minor: of the minor ticks, whose weight and rotation are their own)
    ax, kw = gca(), dict(kw)
    minor = bool(kw.pop("minor", False))
    if ticks is None and labels is not None:
        raise TypeError("%sticks(): Parameter 'labels' can't be set without setting 'ticks'" % a)
    if ticks is not None:
        getattr(ax, "set_%sticks" % a)(ticks, labels, minor=minor, **({} if labels is None else kw))
    elif not kw:
        from matplotlib._axes_geometry import ticks_now
        return None if minor else ticks_now(ax, a)
    if labels is None:
        from matplotlib.text import _weight_arg
        given, weight = _weight_arg(None, kw, update=False)
        if given:
            ax._set_tick_weight(a, minor, weight)
        if kw.get("rotation") is not None:
            ax._opts["_" + a + "minor_rotation" if minor else a + "tick_rotation"] = _rotation(kw["rotation"])
    elif kw.get("fontdict") is not None:
        kw.update(kw["fontdict"])
    if kw.get("fontsize", kw.get("size")) is not None:
        ax._opts[a + "tick_size"] = _size_px(kw.get("fontsize", kw.get("size")), 10)


def colorbar(mappable=None, cax=None, ax=None, **kw):
    return _colorbar(gcf(), mappable, cax, ax, **kw)


def _cmap(cmap):
    """A cmap= argument checked as matplotlib checks it (matplotlib.cm,
    imported only when one is given)"""
    if cmap is None:
        return None
    from matplotlib.cm import _cmap as check
    return check(cmap)


def get_cmap(name=None, lut=None):
    """A colormap by name (rcParams['image.cmap'] by default), or the one given."""
    from matplotlib.cm import _colormaps, _invalid, _NAMES_ALL
    if name is None:
        name = rcParams["image.cmap"]
    if isinstance(name, _Colormap):
        return name
    if not isinstance(name, str) or name not in _colormaps:
        raise ValueError(_invalid(name, "name", sorted(_NAMES_ALL)))
    if lut is not None:
        # (matplotlib's: the colormap resampled to lut colors)
        return _colormaps[name].resampled(lut)
    return _colormaps[name]


def contourf(*args, **kw):
    r = gca().contourf(*args, **kw)
    sci(r)
    return r


def GridSpec(*args, **kw):
    from matplotlib.gridspec import GridSpec as G
    return G(*args, **kw)


# ---------------------------------------------------------------- contour sets, colorbars, pictures

def _short(v):
    return ("%.4g" % v).replace("-", "\u2212")


def _fine(Z, X, Y, x0, x1, y0, y1, W=480, H=360, corner_mask=True):
    """Z on a fine W x H raster of [x0, x1] x [y0, y1] (rows from y0 up), interpolated
    bilinearly within the grid's cells, as matplotlib's filled contours follow the
    levels' linear crossings; None when the grid is not rectangular"""
    import numpy as np
    ny, nx = Z.shape
    if ny < 2 or nx < 2:
        return None
    if X is None:
        xs = np.arange(float(nx))
    else:
        Xa = np.asarray(X, dtype=float)
        xs = Xa if Xa.ndim == 1 else Xa[0]
        if Xa.ndim == 2 and not bool(np.all(Xa == xs.reshape((1, nx)))):
            return None
    if Y is None:
        ys = np.arange(float(ny))
    else:
        Ya = np.asarray(Y, dtype=float)
        ys = Ya if Ya.ndim == 1 else Ya[:, 0]
        if Ya.ndim == 2 and not bool(np.all(Ya == ys.reshape((ny, 1)))):
            return None
    if xs.shape[0] != nx or ys.shape[0] != ny:
        return None
    if xs[0] > xs[-1]:
        xs, Z = xs[::-1], Z[:, ::-1]
    if ys[0] > ys[-1]:
        ys, Z = ys[::-1], Z[::-1, :]
    if not (bool(np.all(np.diff(xs) > 0)) and bool(np.all(np.diff(ys) > 0))):
        return None
    W, H = max(W, nx), max(H, ny)
    fx = np.interp(np.linspace(x0, x1, W), xs, np.arange(float(nx)))
    fy = np.interp(np.linspace(y0, y1, H), ys, np.arange(float(ny)))
    j0 = np.clip(np.floor(fx), 0, nx - 2).astype(int)
    i0 = np.clip(np.floor(fy), 0, ny - 2).astype(int)
    tx = (fx - j0).reshape((1, W))
    ty = (fy - i0).reshape((H, 1))
    I0 = np.tile(i0.reshape((H, 1)), (1, W))
    J0 = np.tile(j0.reshape((1, W)), (H, 1))
    a, b, c, d = Z[I0, J0], Z[I0, J0 + 1], Z[I0 + 1, J0], Z[I0 + 1, J0 + 1]
    # (in the form that leaves a constant cell's value exact, so it stays in its band)
    top, bot = a + (b - a) * tx, c + (d - c) * tx
    out = top + (bot - top) * ty
    na, nb, nc, nd = np.isnan(a), np.isnan(b), np.isnan(c), np.isnan(d)
    one = (na.astype(int) + nb + nc + nd) == 1
    if corner_mask and bool(one.any()):
        # (a cell with one invalid corner: the triangle of the other three drawn, as matplotlib's corner_mask,
        # linear across it; the invalid corner's half not drawn)
        tx, ty = np.broadcast_to(tx, out.shape), np.broadcast_to(ty, out.shape)
        nan = np.full(out.shape, np.nan)
        with np.errstate(invalid="ignore"):
            for miss, inside, plane in (
                    (na, tx + ty >= 1, d + (1 - ty) * (b - d) + (1 - tx) * (c - d)),
                    (nb, ty >= tx, a + ty * (c - a) + tx * (d - c)),
                    (nc, tx >= ty, a + tx * (b - a) + ty * (d - b)),
                    (nd, tx + ty <= 1, a + tx * (b - a) + ty * (c - a))):
                m = one & miss
                out = np.where(m, np.where(inside, plane, nan), out)
    return out


def _maxn_ticks(vmin, vmax, nbins, min_n_ticks):
    """matplotlib's MaxNLocator(nbins, min_n_ticks=min_n_ticks).tick_values(vmin, vmax), its default steps (ported
    from Matplotlib 3.11.1's ticker.py, matplotlib License, PSF-based)"""
    import numpy as np, math
    from _graphics import _mpl_nonsingular
    vmin, vmax = _mpl_nonsingular(float(vmin), float(vmax), 1e-13, 1e-14)
    dv = abs(vmax - vmin)
    meanv = (vmax + vmin) / 2
    offset = 0 if abs(meanv) / dv < 100 else math.copysign(10 ** (math.log10(abs(meanv)) // 1), meanv)
    scale = 10 ** (math.log10(dv / nbins) // 1)
    _vmin, _vmax = vmin - offset, vmax - offset
    base = np.array([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10])
    steps = np.concatenate([0.1 * base[:-1], base, [10 * base[1]]]) * scale
    raw = (_vmax - _vmin) / nbins
    large = steps >= raw
    if rcParams.get("axes.autolimit_mode") == "round_numbers":
        # (a step whose nbins intervals from the floored start reach the end, as matplotlib's)
        large = large & ((_vmin // steps) * steps + steps * nbins >= _vmax)
    large = np.nonzero(large)[0]
    istep = int(large[0]) if len(large) else len(steps) - 1

    def closeto(ms, edge, step):
        # (matplotlib's _Edge_integer: more slop when the offset is large for the step)
        tol = min(0.4999, max(1e-10, 10 ** (math.log10(abs(offset) / step) - 12))) if offset else 1e-10
        return abs(ms - edge) < tol
    for step in steps[:istep + 1][::-1]:
        best_vmin = (_vmin // step) * step
        d, m = divmod(_vmin - best_vmin, step)
        low = d + 1 if closeto(m / step, 1, step) else d
        d, m = divmod(_vmax - best_vmin, step)
        high = d if closeto(m / step, 0, step) else d + 1
        ticks = np.arange(low, high + 1) * step + best_vmin
        if int(((ticks <= _vmax) & (ticks >= _vmin)).sum()) >= min_n_ticks:
            break
    return ticks + offset


def _log_ticks10(vmin, vmax, numticks):
    """matplotlib's LogLocator(numticks=numticks).tick_values(vmin, vmax) with no axis: base 10, major ticks only
    (numticks None asks for 9; ported from Matplotlib 3.11.1's ticker.py, matplotlib License, PSF-based)"""
    import numpy as np, math
    n_request = 9 if numticks is None else numticks
    if vmin <= 0.0 or not math.isfinite(vmin):
        raise ValueError("Data cannot be log-scaled because all values are <= 0.")
    if vmax < vmin:
        vmin, vmax = vmax, vmin
    efmin, efmax = (float(v) for v in np.log10([vmin, vmax]))
    emin, emax = math.ceil(efmin), math.floor(efmax)
    n_avail = emax - emin + 1
    stride = n_avail // (n_request + 1) + 1
    nr = math.ceil(n_avail / stride)
    if nr <= n_request:
        n_request = nr
    if n_request == 0:
        decades = [emin - 1, emax + 1]
    elif n_request == 1:
        mid = round((efmin + efmax) / 2)
        stride = max(mid - (emin - 1), (emax + 1) - mid)
        decades = [mid - stride, mid, mid + stride]
    else:
        stride = (n_avail - 1) // (n_request - 1)
        if stride < n_avail / n_request:
            stride = n_avail // n_request
        olo = max(n_avail - stride * n_request, 0)
        ohi = min(n_avail - stride * (n_request - 1), stride)
        offset = (-emin) % stride
        if not olo <= offset < ohi:
            offset = olo
        decades = list(builtin_range(emin + offset - stride, emax + stride + 1, stride))
    return 10.0 ** np.array(decades)


def _contour_levels(Z, levels, locator, logscale, extend, is_bool, filled=True):
    """matplotlib's ContourSet levels (_process_contour_level_args and _autolev): those given, as floats, or a
    count's (7 by default) from its locator (MaxNLocator(N + 1, min_n_ticks=1), LogLocator(numticks=N) for a log
    norm, or the one given) over the data's finite range, trimmed to it (one fewer each side extended)"""
    import numpy as np, numbers
    if levels is None and is_bool:
        levels = [0, .5, 1] if filled else [.5]
    if levels is None or isinstance(levels, numbers.Integral):
        finite = Z[np.isfinite(Z)]
        # (no finite value: NaN bounds, as matplotlib's fully masked array gives; its locator widens them)
        zmin, zmax = (float(finite.min()), float(finite.max())) if finite.size else (math.nan, math.nan)
        if logscale and zmin <= 0:
            pos = finite[finite > 0]  # (contourf warned: the values at or below 0 masked)
            zmin = float(pos.min()) if pos.size else zmin
        if locator is not None:
            # (what it returns, kept: a list stays a list, as matplotlib's)
            lev = locator.tick_values(zmin, zmax)
        elif logscale:
            lev = _log_ticks10(zmin, zmax, None if levels is None else int(levels))
        else:
            lev = _maxn_ticks(zmin, zmax, (7 if levels is None else int(levels)) + 1, 1)
        if getattr(locator, "_symmetric", False):
            out = lev
        else:
            a = np.asarray(lev, dtype=float)
            under = np.nonzero(a < zmin)[0]
            i0 = int(under[-1]) if len(under) else 0
            over = np.nonzero(a > zmax)[0]
            i1 = int(over[0]) + 1 if len(over) else len(lev)
            if extend in ("min", "both"):
                i0 += 1
            if extend in ("max", "both"):
                i1 -= 1
            if i1 - i0 < 3:
                i0, i1 = 0, len(lev)
            out = lev[i0:i1]
    else:
        out = np.asarray(levels, np.float64)
    if filled and len(out) < 2:
        raise ValueError("Filled contours require at least 2 levels.")
    if len(out) > 1 and np.min(np.diff(out)) <= 0.0:
        raise ValueError("Contour levels must be increasing")
    return out


def _contour_color(v, cmap):
    """a contour band's color from its norm's value v, as matplotlib's to_rgba: an integer (BoundaryNorm's) the
    colormap's color of that index (its alpha too), a number the colormap's at that fraction, below 0 or above 1 (an
    infinity too) its under or over color (its first or last), NaN none"""
    import numpy as np
    v = v.item() if hasattr(v, "item") else v
    cobj = _cmap_object(cmap or _default_cmap())
    if isinstance(v, (int, np.integer)) and not isinstance(v, bool):
        n = int(getattr(cobj, "N", 256) or 256)
        r, g, b, al = (float(t) for t in cobj(min(max(int(v), 0), n - 1)))
        rgb = (round(r * 255), round(g * 255), round(b * 255))
        return "#%02x%02x%02x" % rgb if al >= 1 else "rgba(%d, %d, %d, %s)" % (rgb + (("%.6f" % al).rstrip("0").rstrip("."),))
    if v is None or (isinstance(v, float) and math.isnan(v)) or (hasattr(np, "ma") and v is np.ma.masked):
        return "none"
    v = float(v)
    if math.isnan(v):
        return "none"
    return colormap(min(max(v, 0.0), 1.0), cmap or _default_cmap())


class ContourSet:
    """What contourf returns: the levels and the bands' colors (a mappable for colorbar)."""

    def __init__(self, levels, cmap, colors, extend, alpha, norm=None, log=None):
        import numpy as np
        # (levels: an ndarray, as matplotlib's; _L the same floats, for drawing)
        self._L = levels = [float(v) for v in levels]
        self.levels = np.asarray(levels, dtype=np.float64)
        from matplotlib.colors import LogNorm
        log = isinstance(norm, LogNorm) if log is None else log
        if norm is not None:
            self.norm = norm
            if hasattr(norm, "autoscale_None"):
                # (a log norm scaled to the levels it can take, positive and finite, as matplotlib's)
                norm.autoscale_None(np.array([v for v in levels if 0 < v < math.inf] or levels)
                                    if isinstance(norm, LogNorm) else self.levels)
            if extend not in (None, "neither") and getattr(norm, "clip", False):
                norm.clip = False  # (extensions need the values past the ends, as matplotlib's)
        self.cmap = cmap
        if colors is not None and not isinstance(colors, str):
            colors = list(colors)  # (an iterator read once)
        # (its extend, as matplotlib's ContourSet.extend; its colors given, or its colormap's (as it was when made);
        # its alpha)
        self.extend = "neither" if extend is None else extend
        self._explicit = colors is not None
        self._colors = ([colors] if isinstance(colors, str) else list(colors)) if colors is not None else None
        self._tip_cmap = cmap or _default_cmap()
        self._alpha = alpha
        n = len(levels) - 1
        lo, hi = levels[0], levels[-1]
        mids = [(levels[i] + levels[i + 1]) / 2 for i in builtin_range(n)]
        if colors is not None:
            cl = [colors] if isinstance(colors, str) else list(colors)
            band = [to_color(cl[i % len(cl)]) for i in builtin_range(n)]
        else:
            if norm is not None:
                # (each band at its norm's value of its middle, as matplotlib's to_rgba of the layers: for a log norm
                # the middle in log space, sqrt(lower) * sqrt(upper), a band of a level at or below 0 not drawn; an
                # integer (BoundaryNorm's) the colormap's color of that index)
                rt = lambda v: math.sqrt(v) if v >= 0 else math.nan
                if log:
                    mids = [rt(levels[i]) * rt(levels[i + 1]) for i in builtin_range(n)]
                band = []
                for m in mids:
                    if log and not m > 0:
                        band.append("none")
                        continue
                    band.append(_contour_color(norm(m), cmap))
            else:
                band = [colormap((m - lo) / (hi - lo) if hi > lo else 0.5, cmap or _default_cmap()) for m in mids]
        self._band = band
        a = int(round(255 * (1.0 if alpha is None else float(alpha))))
        clear = (0, 0, 0, 0)
        rgba = [clear if c == "none" else _rgb(c) + (a,) for c in band]
        if colors is None and norm is not None and (log or hasattr(norm, "autoscale_None")):
            # (an extension's color: its norm's value of the layer past the levels (+-1e250, or 1e-250 and 1e250
            # under a log norm, as matplotlib's), the colormap's under or over color past its ends)
            ends = ((rt(1e-250) * rt(levels[0]), rt(levels[-1]) * rt(1e250)) if log else
                    ((-1e250 + levels[0]) / 2, (levels[-1] + 1e250) / 2))
            lo_c, hi_c = ((clear if c == "none" else _rgb(c) + (a,)) for c in (_contour_color(norm(e), cmap) for e in ends))
        elif colors is None:
            # (an extension's color: the colormap's under or over color, its first or last, as matplotlib's layer
            # past the levels maps to, not the end band's)
            lo_c, hi_c = (_rgb(colormap(f, cmap or _default_cmap())) + (a,) for f in (0.0, 1.0))
        else:
            lo_c, hi_c = rgba[0], rgba[-1]
        below = lo_c if extend in ("min", "both") else clear
        above = hi_c if extend in ("max", "both") else clear
        # digitize: 0 below the first level, 1..n the bands, n+1 above
        self._lut = [below] + rgba + [above]

    def get_cmap(self):
        return self.cmap

    def get_clim(self):
        # (its norm's limits (given, or scaled to the levels), as matplotlib's)
        norm = getattr(self, "norm", None)
        if norm is not None and getattr(norm, "vmin", None) is not None and getattr(norm, "vmax", None) is not None:
            return (norm.vmin, norm.vmax)
        return (self._L[0], self._L[-1])


_CB_XLABEL_SHIFT = 2  # (px: a colorbar below its Axes, its label moved away from the strip to matplotlib's place)


class _ExtendTips(_Primitive):
    """A colorbar's extension triangles, placed at draw time by its axes' ends (wherever its view and its direction put
    them, as matplotlib's patches in axes coordinates): each 5% of the axes' length beyond it, unclipped, filled with
    the color below the range at the 'min' end and above it at the 'max' end."""
    kind = "colorbar_extends"

    def __init__(self, axis, extend, under, over, alpha=None, frac=(0.05, 0.05)):
        super().__init__(clip=False, legend_role="none")
        self.axis, self.extend, self.under, self.over, self.alpha = axis, extend, under, over, alpha
        self.frac = frac  # (the 'min' and 'max' extensions' lengths, fractions of the axes' length: extendfrac)

    def bbox(self):
        return None

    def svg(self, P):
        along = "_y" if self.axis == "y" else "_x"
        rising = getattr(P, along + "0") <= getattr(P, along + "1")
        out = []
        for end, rgba in (("min", self.under), ("max", self.over)):
            if self.extend not in ("both", end):
                continue
            start = (end == "min") == rising
            # (extendfrac's first length the start end's (bottom, left), its second the far end's, as matplotlib's
            # locator reads them, whichever way the axis runs)
            f = self.frac[0] if start else self.frac[1]
            base, tip = (0.0, -f) if start else (1.0, 1.0 + f)
            pts = [(0.0, base), (0.5, tip), (1.0, base)]
            if self.axis == "y":
                xy = [(P.left + a * P.w, P.top + P.h - f * P.h) for a, f in pts]
            else:
                xy = [(P.left + f * P.w, P.top + P.h - a * P.h) for a, f in pts]
            a = rgba[3] if len(rgba) > 3 else 1.0
            if self.alpha is not None:
                a *= float(self.alpha)
            d = "M" + "L".join(_svg_num(x) + " " + _svg_num(y) for x, y in xy) + "Z"
            fill = "#%02x%02x%02x" % tuple(int(round(float(c) * 255)) for c in rgba[:3])
            # (the opacity at full precision, as matplotlib's SVG writes it: 0.004 is not 0)
            out.append('<path d="%s" fill="%s"%s/>' % (d, fill, ' fill-opacity="%s"' % ("%.6g" % a) if a < 1 else ""))
        return "".join(out)

    def describe(self):
        return "colorbar extensions"


def _watch_norm(art, prim, norm):
    """an artist colored through a norm: colored again when it is drawn, if the norm's limits have changed since (by
    another artist's colorbar, or set), as matplotlib colors it when it is drawn"""
    drawn = [(norm.vmin, norm.vmax)]

    def again():
        now = (norm.vmin, norm.vmax)
        if now != drawn[0] and None not in now and hasattr(art, "_recolor"):
            art._recolor(*now)
        drawn[0] = now
    prim._mapped = again


def _widen_clim(m, lo, hi):
    """A mappable's limits set to lo and hi by its colorbar, and it drawn with them, as matplotlib's (one value in the
    colormap's middle, not at its low end)"""
    norm = getattr(m, "norm", None)
    if norm is not None and hasattr(norm, "vmin") and m.get_clim() == (norm.vmin, norm.vmax):
        norm.vmin, norm.vmax = lo, hi
    m._clim = (lo, hi)
    if hasattr(m, "_recolor"):
        m._recolor(lo, hi)


class Colorbar:
    """A colorbar in its own axes (cax), ticks and a label on the right: a contour
    set's bands, or a continuous mappable's colormap from vmin to vmax (an image,
    a scatter colored by values, a ScalarMappable)."""

    def __init__(self, mappable, cax, orientation="vertical", boundaries=None, values=None, spacing="uniform",
                 extend="neither"):
        self.mappable, self.ax, self.orientation = mappable, cax, orientation
        across = orientation == "horizontal"  # (the values along x, low at the left, as matplotlib's)
        from matplotlib.colors import BoundaryNorm, LogNorm
        self.extend, self.spacing, self._tips = extend, spacing, None
        norm = getattr(mappable, "norm", None)
        contours = hasattr(mappable, "levels") and hasattr(mappable, "_band")
        for a in "xy":
            cax._opts.pop("%swarp" % a, None)
        # (a log norm's colorbar, unless boundaries are given (their own scale): its long axis log, as matplotlib's)
        log = isinstance(norm, LogNorm) and (contours or boundaries is None)
        steps = False  # (whether the axis goes by equal steps between the boundaries)
        if contours:
            self._bounds, colors = [float(v) for v in getattr(mappable, "_L", mappable.levels)], list(mappable._band)
            # (MATLAB mode's bar, bands of a colormap over its range: a linear scale with its own ticks)
            steps = not log and not getattr(mappable, "_linear", False)
        else:
            self._bounds, colors = self._boundary_bands(boundaries, values)
            steps = self._bounds is not None and (values is None or boundaries is not None or isinstance(norm, BoundaryNorm))
        # (how the lengths of its bands are measured for extendfrac='auto': in equal steps between boundaries, a log
        # contour set's too, else on a scale of those values, or of values= alone by the norm)
        self._measure = (None if self._bounds is None else "norm" if not (steps or contours) else
                         "steps" if spacing != "proportional" else "values")
        if self._bounds is not None:
            L = self._bounds
            lo, hi = L[0], L[-1]
            # (boundaries that decrease: no band drawn, as matplotlib's, whose scale can't take them)
            rects = [(p, 0.0, q - p, 1.0) if across else (0.0, p, 1.0, q - p) for p, q in zip(L, L[1:])] if lo <= hi else []
            cax._prims = [Rects(rects, colors=colors)]
        else:
            import numpy as np
            lo, hi = mappable.get_clim()
            if log and not (lo is not None and hi is not None and 0 < lo < float("inf") and 0 < hi < float("inf")):
                # (bounds a log scale can't take, as an autoscaled LogNorm of no positive value leaves them:
                # matplotlib's error)
                raise ValueError("Invalid vmin or vmax")
            if lo is None or hi is None:
                # (an unscaled norm, as a ScalarMappable's without set_array: matplotlib's colorbar makes it 0 to 1)
                lo, hi = 0.0, 1.0
                if hasattr(mappable, "set_clim"):
                    mappable.set_clim(lo, hi)
            lo, hi = float(lo), float(hi)
            if isinstance(mappable, _LineCollection):
                mappable._set_clim((lo, hi), colorbar=True)
                lo, hi = mappable.get_clim()
            else:
                # (its limits in order and apart, as matplotlib's nonsingular leaves them, the mappable's too)
                limits = _colorbar_range(lo, hi)
                if limits != (lo, hi):
                    _widen_clim(mappable, *limits)
                lo, hi = limits
            # (256 rows of the colormap, the highest value at the top; across, 256 columns, the lowest at the left)
            cmap = mappable.get_cmap() if hasattr(mappable, "get_cmap") else getattr(mappable, "cmap", None)
            px = np.zeros((1, 256, 4) if across else (256, 1, 4), dtype=np.uint8)
            # (each color's alpha, the colormap's (a ListedColormap's '#ff00ff40'), or the mappable's alpha in its place,
            # as matplotlib's colorbar draws its solids)
            artist_alpha = getattr(mappable, "_alpha", None)
            if artist_alpha is None and hasattr(mappable, "get_alpha"):
                try:
                    artist_alpha = mappable.get_alpha()
                except Exception:
                    artist_alpha = None
            cobj = _cmap_object(cmap or _default_cmap())
            # (one cell per colormap entry, as matplotlib's colorbar of a continuous norm: none skipped, a 512-color
            # map's too; 256 at least, as before)
            n = max(256, int(getattr(cobj, "N", 256) or 256))
            px = np.zeros((1, n, 4) if across else (n, 1, 4), dtype=np.uint8)
            for i in builtin_range(n):
                k = i if across else n - 1 - i
                if n == 256:
                    t = k / 255
                    rgb = tuple(_rgb(colormap(t, cmap or _default_cmap())))
                    a = cobj(t)[3]
                else:
                    r, g_, b, a = cobj(k * int(getattr(cobj, "N", n)) // n)
                    rgb = (int(round(r * 255)), int(round(g_ * 255)), int(round(b * 255)))
                a = float(artist_alpha) if isinstance(artist_alpha, (int, float)) else float(a)
                c = rgb + (int(round(a * 255)),)
                if across:
                    px[0, i] = c
                else:
                    px[i, 0] = c
            what = "colorbar from %s to %s" % (_short(lo), _short(hi))
            cax._prims = [Image(_png_url(px), lo, hi, 0.0, 1.0, first_col_x=lo, what=what) if across else
                          Image(_png_url(px), 0.0, 1.0, lo, hi, first_row_y=hi, what=what)]
        self.vmin, self.vmax = lo, hi
        if across:
            # (its label where matplotlib's is: below the strip 2 px further than an Axes' x label is drawn here, above
            # it where an x label above is drawn, #4881)
            self._label_shift = 0 if cax._opts.get("xaxis_side") == "top" else _CB_XLABEL_SHIFT
            cax._opts.update({"xmin": lo, "xmax": hi, "ymin": 0.0, "ymax": 1.0, "margins": 0, "yticks": [],
                              "_colorbar": True, "xlabel_pad": self._label_shift})
        else:
            cax._opts.update({"xmin": 0.0, "xmax": 1.0, "ymin": lo, "ymax": hi, "margins": 0, "xticks": [],
                              "yaxis_side": "right", "_colorbar": True})
        # (the long axis's scale: log for a log norm; a colorbar axes reused, its earlier bar's log scale not kept)
        get_scale, set_scale = getattr(cax, "get_%sscale" % self._long()), getattr(cax, "set_%sscale" % self._long())
        if log:
            set_scale("log")
        elif get_scale() != "linear":
            set_scale("linear")
        if steps and spacing != "proportional" and len(self._bounds) > 1:
            cax._opts["%swarp" % self._long()] = self._bounds if lo <= hi else []
        if lo > hi:
            getattr(cax, "set_%slim" % self._long())(lo, hi)

        if isinstance(mappable, _LineCollection):
            self._strip = cax._prims[0]
            mappable._colorbars.append(self)

    def _boundary_bands(self, boundaries, values):
        """the boundaries of the bar's bands inside its extensions, a color for each, from boundaries=, values= or a
        BoundaryNorm's; (None, None) with none of them.  Ported from Matplotlib 3.11.1's Colorbar._process_values
        (matplotlib License; NOTICE.md)"""
        from matplotlib.colors import BoundaryNorm, Normalize
        m, norm = self.mappable, getattr(self.mappable, "norm", None)
        lower, upper = self.extend in ("both", "min"), self.extend in ("both", "max")
        if boundaries is not None:
            boundaries = [float(v) for v in boundaries]
        if values is not None:
            at = [float(v) for v in values]
            L = boundaries
            if L is None:
                L = [(p + q) / 2 for p, q in zip(at, at[1:])]
                L = [2 * L[0] - L[1]] + L + [2 * L[-1] - L[-2]]
            if norm is not None and (norm.vmin is None or norm.vmax is None):
                # (limits the norm has none of: matplotlib calls it first with the boundaries values= has, or with
                # boundaries= too with the color of an extension's end, else with the values)
                norm.autoscale_None(L if boundaries is None else at[:1] if lower else at[-1:] if upper else at)
            L = L[lower:len(L) - upper]
        elif isinstance(norm, BoundaryNorm) or boundaries is not None:
            L = [float(v) for v in norm.boundaries] if isinstance(norm, BoundaryNorm) else boundaries
            at = [L[0] - 0.5] * lower + [(p + q) / 2 for p, q in zip(L, L[1:])] + [L[-1] + 0.5] * upper
        else:
            return None, None
        if values is None and not isinstance(norm, BoundaryNorm) or norm is None:
            # (its limits as matplotlib's colorbar leaves them, in order and apart: 0 to 1 for an unscaled one, as a
            # ScalarMappable's without values)
            lo, hi = m.get_clim()
            limits = _colorbar_range(0.0 if lo is None else float(lo), 1.0 if hi is None else float(hi))
            if limits != (lo, hi) and hasattr(m, "set_clim"):
                m.set_clim(*limits)
            if norm is None:
                norm = Normalize(*limits)
            else:
                norm.vmin, norm.vmax = limits
            if limits != (lo, hi):
                _widen_clim(m, *limits)  # (what is plotted is drawn by those limits too)
        cmap = _cmap_object((m.get_cmap() if hasattr(m, "get_cmap") else None) or _default_cmap())
        alpha = getattr(m, "_alpha", None)

        def color(v):
            t = norm(v)
            return tuple(cmap(t.item() if hasattr(t, "item") else t))

        self._tips = (color(at[0]), color(at[-1]))
        return L, [to_color(c[:3] + (c[3] if alpha is None else alpha,)) for c in map(color, at[lower:len(at) - upper])]

    def _band_ends(self):
        """the lengths of the first and the last band of the bar, in its length (extendfrac='auto')"""
        L = self._bounds
        if self._measure == "steps" and L[0] <= L[-1]:
            from _graphics import _even_steps
            L = [_even_steps(L, v) for v in L]
        elif self._measure == "norm" and getattr(self.mappable, "norm", None) is not None:
            L = [float(self.mappable.norm(v)) for v in L]
        whole = L[-1] - L[0]
        return ((L[1] - L[0]) / whole, (L[-1] - L[-2]) / whole) if len(L) > 1 and whole else (1.0, 1.0)

    def get_ticks(self, minor=False):
        """The ticks of the long axis, as matplotlib's."""
        return getattr(self.ax, "get_%sticks" % self._long())(minor=minor)

    def _update_limits(self, lo, hi):
        # Linear scaling changes the strip's extent, not its pixels.
        self.vmin, self.vmax = lo, hi
        if self._strip not in self.ax._prims:
            return
        a = self._long()
        self.ax._opts[a + "min"], self.ax._opts[a + "max"] = lo, hi
        strip = self._strip
        strip.options["what"] = "colorbar from %s to %s" % (_short(lo), _short(hi))
        if a == "x":
            strip.x0, strip.x1, strip.options["first_col_x"] = lo, hi, lo
        else:
            strip.y0, strip.y1, strip.options["first_row_y"] = lo, hi, hi

    def _long(self):
        # (the axis the values run along: y, x for a horizontal colorbar)
        return "x" if self.orientation == "horizontal" else "y"

    def _add_extends(self):
        # (extend=: a triangle beyond each end extended, 5% of the bar's length, drawn outside its axes wherever its
        # view puts its ends, in the colors matplotlib's colormap gives below and above its range (a contour set's:
        # its own, as its ListedColormap's under and over), with their alpha and the mappable's)
        if self.extend == "neither":
            return
        m = self.mappable
        if getattr(m, "_explicit", False):
            # (matplotlib's ContourSet: colors for the extensions too, the first and last, when there is one more
            # for each; else the ListedColormap of the bands' N colors, its first and last)
            cl, n = m._colors, len(m.levels) - 1
            lower, upper = self.extend in ("both", "min"), self.extend in ("both", "max")
            whole = (lower or upper) and len(cl) == n + lower + upper
            base = cl[1 if whole and lower else 0:]
            listed = [base[i % len(base)] for i in builtin_range(n)]
            under = cl[0] if whole and lower else listed[0]
            over = cl[-1] if whole and upper else listed[-1]
            under, over = (tuple(_to_rgba(c)) for c in (under, over))
        elif self._tips is not None:
            # (the colors of the bands beyond its boundaries, through its norm)
            under, over = self._tips
        else:
            cmap = getattr(m, "_tip_cmap", None) or (m.get_cmap() if hasattr(m, "get_cmap") else None)
            cmap = _cmap_object(cmap or _default_cmap())
            # (below and above the norm's range, unless it clips)
            inside = hasattr(m, "_tip_cmap") or getattr(getattr(m, "norm", None), "clip", False)
            under, over = tuple(cmap(0.0 if inside else -1.0)), tuple(cmap(1.0 if inside else 2.0))
        alpha = getattr(m, "_alpha", None)
        if alpha is None and hasattr(m, "get_alpha"):
            alpha = m.get_alpha()
        if alpha is not None:
            # (an artist's alpha replaces the colors' own, as matplotlib's to_rgba(..., alpha))
            under, over = tuple(under[:3]) + (1.0,), tuple(over[:3]) + (1.0,)
        self.ax._prims.append(_ExtendTips(self._long(), self.extend, under, over, alpha, self._extendfrac))


    def set_label(self, label, *, loc=None, labelpad=None, **kw):
        # (the label required, loc one along the long axis, checked before the label changes, as matplotlib's)
        places = ("left", "center", "right") if self._long() == "x" else ("bottom", "center", "top")
        if loc is not None and loc not in places:
            raise ValueError("%r is not a valid value for loc. Supported values are %s"
                             % (loc, ", ".join("'%s'" % v for v in places)))
        # (None clears it, as matplotlib's Text.set_text(None))
        self.ax._opts[self._long() + "label"] = "" if label is None else str(label)
        from matplotlib.text import _weight_arg
        given, weight = _weight_arg(None, kw)
        if given:
            self.ax._label_texts()[self._long()]._weight = weight
        if labelpad is not None:
            # (an x label's pad beyond matplotlib's default 4 points, which its place already holds)
            pad = float(labelpad) - (4 if self._long() == "x" else 0)
            self.ax._opts[self._long() + "label_pad"] = pad * PT + (self._label_shift if self._long() == "x" else 0)

    def set_ticks(self, ticks, labels=None, **kw):
        # (on the long axis, minor=True its minor ticks, the major ones kept, as matplotlib's; the view widened to take
        # them in, as Axis.set_ticks does)
        import numpy as np
        if np.ndim(ticks) > 1:
            raise ValueError("'locs' must be 1D with shape (N,), but your input has shape %s" % (np.shape(ticks),))
        a, kw = self._long(), dict(kw)
        minor = bool(kw.pop("minor", False))
        strfmt = self.ax._opts.get(a + "tick_strfmt")
        if labels is not None and not minor:
            # (labels given: they replace format='s formatter, as matplotlib's FixedFormatter; ticks moved later keep
            # them, by value)
            for shared in self.ax._group(a):
                shared._opts.pop(a + "tick_strfmt", None)
        elif labels is None and strfmt is not None and not minor and not kw:
            # (format=: its formatter's labels of the values as given, their types kept ('{x:d}' of ints))
            from _graphics import _strfmt_labels
            labels = _strfmt_labels(strfmt, list(ticks))
        getattr(self.ax, "set_%sticks" % a)(ticks, labels, minor=minor, **kw)

    def set_ticklabels(self, labels, **kw):
        getattr(self.ax, "set_%sticklabels" % self._long())(labels, **{**kw, "minor": bool(kw.get("minor", False))})


_NO_MAPPABLE = ("No mappable was found to use for colorbar creation. First define a mappable such as an image "
                "(with imshow) or a contour set (with contourf).")


def _colorbar_range(lo, hi):
    """a norm's limits as matplotlib's colorbar leaves them: in order, and apart, by a tenth of each when they are the
    same (-0.1 to 0.1 for 0, and for limits that aren't finite).  It sets the low one first, so limits given the other
    way round are for a moment the same, and the low one stays a tenth lower"""
    def apart(lo, hi):
        big = max(abs(lo), abs(hi))
        if not (math.isfinite(lo) and math.isfinite(hi)) or big < 1e21 * 2.0 ** -1022:
            return -0.1, 0.1
        return (lo - 0.1 * abs(lo), hi + 0.1 * abs(hi)) if hi - lo <= big * 1e-15 else (lo, hi)
    if hi < lo:
        return apart(hi, hi)[0], apart(hi, lo)[1]
    return apart(lo, hi)


def _colorbar(fig, mappable, cax, ax, **kw):
    from matplotlib._axes_geometry import _extendfrac, checked_location
    if mappable is None:
        mappable = getattr(fig, "_gci", None)
        if mappable is None:
            raise RuntimeError(_NO_MAPPABLE)
    if not (hasattr(mappable, "levels") and hasattr(mappable, "_band")) and not hasattr(mappable, "get_clim"):
        raise TypeError("colorbar() needs a mappable (an image, a contour set, a scatter colored by values, "
                        "a ScalarMappable), not %s" % type(mappable).__name__)
    # (extend=, a contour set's own over it, as matplotlib's Colorbar takes it: its triangular extensions, checked
    # first, as its _api.check_in_list)
    if hasattr(mappable, "levels") and hasattr(mappable, "_band"):
        # (a contour set's own, the keyword not read)
        extend = getattr(mappable, "extend", None) or "neither"
    else:
        extend = kw.get("extend")
        if extend is None:
            # (the colormap's, else a BoundaryNorm's own, as matplotlib's)
            cm = mappable.get_cmap() if hasattr(mappable, "get_cmap") else None
            extend = getattr(cm, "colorbar_extend", False)
            if extend is False:
                extend = getattr(getattr(mappable, "norm", None), "extend", "neither")
        if extend not in {"neither": 0, "both": 0, "min": 0, "max": 0}:
            raise ValueError("%r is not a valid value for extend. Supported values are 'neither', 'both', 'min', "
                             "'max'" % (extend,))
    g = None
    # (the current Axes kept current, as matplotlib's Figure.colorbar restores it with sca)
    current = fig.gca() if fig.axes else None
    if cax is None and ax is None and getattr(mappable, "_ax", None) is not None:
        ax = mappable._ax
    if cax is None:
        # room taken from the axes' right side, as matplotlib does
        # (a twin's (twinx) room its host's: both shrink, as matplotlib's twinned Axes)
        from matplotlib._axes_geometry import colorbar_geometry, root
        if ax is None and type(mappable).__name__ == "ScalarMappable":
            raise ValueError("Unable to determine Axes to steal space for Colorbar. Either provide the *cax* argument to "
                             "use as the Axes for the Colorbar, provide the *ax* argument to steal space from it, or add "
                             "*mappable* to an Axes.")
        parent = root(ax if ax is not None else fig.gca())
        # (on the figure its Axes is on, whichever was asked, as matplotlib's)
        fig = parent.figure
        current = fig.gca()
        # (get_position reports matplotlib's make_axes geometry: the
        # arguments kept, and the parent's box before any colorbar)
        g = colorbar_geometry(kw)
        from matplotlib._axes_geometry import _uses_grid as _grid_now
        kept = getattr(parent, "_grid_cell", None)
        if g["use_gridspec"] and getattr(parent, "_bounds", None) is not None and _grid_now(parent, False):
            # (a grid parent moved with set_position: a gridspec colorbar puts it back in its grid, as matplotlib's
            # make_axes_gridspec gives it a new subplot spec)
            parent._rect, parent._bounds, parent._grid_cell = kept[0], None, None
            parent.__dict__.pop("_bounds_cbs", None)
            if kept[1]:
                parent._opts["exact"] = kept[1]
            else:
                parent._opts.pop("exact", None)
        if not g["use_gridspec"]:
            # (use_gridspec=False: placed once, in the parent's box as it is now, as matplotlib's make_axes)
            from matplotlib._axes_geometry import position as _position
            g["frozen"] = _position(parent, original=True)
        fx, fy, fw, fh = parent._rect
        if getattr(parent, "_cb_rect", None) is None:
            parent._cb_rect = parent._rect
        if g["location"] in ("bottom", "top"):
            # (below or above the Axes, as matplotlib's make_axes: the Axes' height less the colorbar's fraction and
            # pad, the colorbar placed by its geometry)
            room = fh * (g["fraction"] + g["pad"])
            parent._rect = (fx, fy if g["location"] == "bottom" else fy + room, fw, fh - room)
            cax = Axes(fig, _Cell((fx, fy + fh - fh * g["fraction"] if g["location"] == "bottom" else fy, fw, fh * g["fraction"])))
            # (the colorbar drawn where matplotlib's geometry puts it; above, its ticks and label above it)
            cax._cb_exact = True
            if g["location"] == "top":
                cax._opts["xaxis_side"] = "top"
        elif g["location"] == "left":
            # (left of the Axes, as matplotlib's make_axes: the Axes' width less the colorbar's fraction and pad, the
            # colorbar drawn where its geometry puts it, its ticks and label on its left)
            room = fw * (g["fraction"] + g["pad"])
            parent._rect = (fx + room, fy, fw - room, fh)
            cax = Axes(fig, _Cell((fx, fy, fw * g["fraction"], fh)))
            cax._cb_exact = cax._cb_left = True
        else:
            # (right of the Axes, as matplotlib's make_axes: the Axes' width less the colorbar's fraction and pad, the
            # colorbar drawn where its geometry puts it)
            room = fw * (g["fraction"] + g["pad"])
            parent._rect = (fx, fy, fw - room, fh)
            cax = Axes(fig, _Cell((fx + fw - fw * g["fraction"], fy, fw * g["fraction"], fh)))
            cax._cb_exact = True
        # (a horizontal one's panel exactly its box, as a 3-D Axes' colorbar's)
        cax._opts["exact"] = parent._opts.get("exact", False) or getattr(cax, "_cb_exact", False)
        if getattr(parent, "name", None) == "3d":
            # (a 3-D Axes is placed as matplotlib places it: its colorbar too)
            cax._opts["exact"] = cax._cb_exact = True
        parent._cbs = getattr(parent, "_cbs", []) + [g]
        cax._cb_of = (parent, len(parent._cbs) - 1)
        if g["panchor"] is not False and getattr(parent, "name", None) != "3d":
            parent.set_anchor(g["panchor"])
        if getattr(parent, "name", None) != "3d":
            # (a 2-D Axes drawn in the box matplotlib's geometry leaves it: _placed; a 3-D one keeps its own square,
            # its _draw_rect)
            parent._cb_box = True
        fig.axes.append(cax)
    if kw.get("spacing", "uniform") not in ("uniform", "proportional"):
        raise ValueError("%r is not a valid value for spacing. Supported values are 'uniform', 'proportional'"
                         % (kw["spacing"],))
    # (an Axes made for it has its ticks and label at its location, whatever ticklocation says; an Axes given at
    # ticklocation, else location, as matplotlib's)
    location, orientation, side = kw.get("location"), kw.get("orientation"), kw.get("ticklocation", "auto")
    if g is None:
        checked_location(location, orientation)
        if side not in ("auto", "left", "right", "top", "bottom"):
            raise ValueError("%r is not a valid value for ticklocation. Supported values are 'auto', 'left', 'right', "
                             "'top', 'bottom'" % (side,))
        along = None if location is None else "horizontal" if location in ("bottom", "top") else "vertical"
        if along is not None and orientation is not None and along != orientation:
            raise TypeError("location and orientation are mutually exclusive")
        orientation = orientation or along or "vertical"
        if side == "auto":
            side = location or ("bottom" if orientation == "horizontal" else "right")
        sides = ("top", "bottom") if orientation == "horizontal" else ("left", "right")
        if side not in sides:
            raise ValueError("%r is not a valid value for position. Supported values are %r, %r" % ((side,) + sides))
    else:
        side = g["location"]
        orientation = "horizontal" if side in ("bottom", "top") else "vertical"
    cax._opts.pop("xaxis_side", None)
    if side == "top":
        cax._opts["xaxis_side"] = "top"
    cb = Colorbar(mappable, cax, orientation, kw.get("boundaries"), kw.get("values"), kw.get("spacing", "uniform"), extend)
    cb.ticklocation = side
    if side == "left":
        cax._opts["yaxis_side"] = "left"
    # (its label always set, "" unless given (None, False, 0 too), an explicit cax's earlier one replaced, as
    # matplotlib's)
    cb.set_label(kw.get("label", ""))
    frac = _extendfrac(kw.get("extendfrac"))
    if frac == "auto":
        # (one boundary interval of the bar's interior: its first and last band, else its colormap's N entries)
        if cb._bounds is not None:
            frac = cb._band_ends()
        else:
            cm = mappable.get_cmap() if hasattr(mappable, "get_cmap") else None
            n = int(getattr(_cmap_object(cm or _default_cmap()), "N", 256) or 256)
            frac = (1.0 / n, 1.0 / n)
    cb._extendfrac = frac
    if g is None and extend != "neither":
        # (an explicit cax: shortened for its extensions too, as matplotlib's locator does)
        cax._cb_extend = (extend, cb._long() == "y", frac)
    if g is not None:
        g["extend"] = extend
        g["extendfrac"] = frac
    cb._add_extends()
    # (the long axis's ticks and labels its own, an explicit cax's earlier ones dropped, as matplotlib's colorbar
    # sets its locator and formatter)
    for k in ("ticks", "ticklabels", "ticklabels_pos"):
        cax._opts.pop(cb._long() + k, None)
    for k in ("ticks_given", "fmt"):
        cax._opts.pop("_" + cb._long() + k, None)
    # (format=, a string: its labels for the long axis's ticks, the locator's or those set, as matplotlib's
    # FormatStrFormatter or StrMethodFormatter; none, an explicit cax's earlier one dropped; on every Axes sharing the
    # axis, as matplotlib's shared formatter)
    if kw.get("format") is not None and not isinstance(kw["format"], str):
        raise NotImplementedError("colorbar(format=%r): only a format string is supported by Sagebrush's matplotlib"
                                  % (kw["format"],))
    for shared in cax._group(cb._long()):
        if kw.get("format") is None:
            shared._opts.pop(cb._long() + "tick_strfmt", None)
        else:
            shared._opts[cb._long() + "tick_strfmt"] = kw["format"]
    ticks = kw.get("ticks")
    from matplotlib.colors import BoundaryNorm
    contours, norm = hasattr(mappable, "levels") and hasattr(mappable, "_band"), getattr(mappable, "norm", None)
    if ticks is None and cb._bounds is not None and not getattr(mappable, "_linear", False) and (
            kw.get("values") is None or kw.get("boundaries") is not None or isinstance(norm, BoundaryNorm) or contours):
        # (its boundaries, a contour set's levels, every k-th so that there are at most ten, those with the value nearest
        # 0, as matplotlib's FixedLocator(boundaries, nbins=10))
        L = list(mappable.levels if contours else norm.boundaries.tolist() if isinstance(norm, BoundaryNorm) else cb._bounds)
        step = max(1, -(-len(L) // 10))
        ticks = L[::step]
        for i in builtin_range(1, step):
            if min(abs(v) for v in L[i::step]) < min(abs(v) for v in ticks):
                ticks = L[i::step]
    a = cb._long()
    keep = {k: cax._opts.get(k) for k in (a + "min", a + "max")}
    if ticks is not None:
        # (ticks=: the long axis's ticks, as matplotlib's FixedLocator; its limits the norm's, as the constructor
        # resets them after: ticks outside them aren't drawn)
        # (boundaries that decrease have places on no scale: their ticks not drawn)
        cb.set_ticks(ticks, [""] * len(ticks) if cb._bounds and cb._bounds[0] > cb._bounds[-1] else None)
    if isinstance(norm, BoundaryNorm):
        # (a minor tick at each other boundary)
        cb.set_ticks(norm.boundaries.tolist(), minor=True)
    cax._opts.update(keep)
    if current is not None:
        fig._ca = (current, len(fig.axes))
    return cb


# (a name of matplotlib.pyplot's that Sagebrush lacks: its AttributeError says so, those of _names.PYPLOT with the
# wording they had before the _not_yet module)
__sagebrush_missing__ = _hint_known(__name__, "matplotlib's pyplot", _names.PYPLOT)


def __getattr__(name):
    # (pyplot.colormaps, matplotlib.colormaps itself, which called is the
    # list of its names: matplotlib.cm imported when it is first used)
    if name == "colormaps":
        from matplotlib.cm import _colormaps
        return _colormaps
    # (Axes.pie's wedge class, made when first read (by pickle too): matplotlib.patches loaded then)
    if name == "_PieWedge":
        return _pie_wedge_class()
    msg = "module 'matplotlib.pyplot' has no attribute %r" % (name,)
    raise _missing(msg, name, __name__)


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
