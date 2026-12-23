"""matplotlib.colors: the colormap classes (enough to build one from colors),
Normalize, and color conversions."""
import itertools
import re as _re
from numbers import Real as _Real
from _graphics import to_color, colormap as _colormap, TAB10 as _TAB10, CSS_COLORS as _CSS_COLORS


# matplotlib's own colormaps that are ListedColormaps (the others are segment ones), with their reverses
_LISTED_BUILTINS = frozenset(n + r for n in (
    "Accent", "Dark2", "Paired", "Pastel1", "Pastel2", "Set1", "Set2", "Set3", "berlin", "cividis", "inferno", "magma",
    "managua", "okabe_ito", "plasma", "tab10", "tab20", "tab20b", "tab20c", "turbo", "twilight", "twilight_shifted",
    "vanimo", "viridis") for r in ("", "_r"))


_forward_seen = None


class _watch_forward:
    """while a colormap's own call runs on scatter's stand-in values: .hit, whether it reached Colormap's call"""

    def __init__(self):
        self.hit = False

    def __enter__(self):
        global _forward_seen
        self.prev, _forward_seen = _forward_seen, self
        return self

    def __exit__(self, *exc):
        global _forward_seen
        _forward_seen = self.prev
        return False


class Colormap:
    # (the colors set for NaN ("bad"), below the range ("under") and above it ("over"); None: matplotlib's defaults,
    # the first entry and the last; and the table with its extremes, made at the first use (None: not yet))
    _rgba_bad = (0.0, 0.0, 0.0, 0.0)
    _rgba_under = _rgba_over = _xlut = None

    def __init__(self, name="custom", N=256, *, bad=None, under=None, over=None):
        self.name, self.N = name, N
        # (as matplotlib's constructor: the colors stored as given, no setter called, and set anew when the map is
        # made again, the ones set before dropped)
        self._rgba_bad = (0.0, 0.0, 0.0, 0.0) if bad is None else to_rgba(bad)
        self._rgba_under = None if under is None else to_rgba(under)
        self._rgba_over = None if over is None else to_rgba(over)
        self._xlut = None
        if type(self) is Colormap and isinstance(name, str):
            # (matplotlib's own colormap by name: its N, its table made only when used)
            from _graphics import cmap_size
            n = cmap_size(name)
            if n is not None:
                self.N = n

    def _exact(self):
        """matplotlib's own table of this colormap, if it is one of its by
        name (exact, _cmap_data), else None"""
        if type(self) is not Colormap or not isinstance(self.name, str):
            return None
        from _graphics import cmap_table
        return cmap_table(self.name)

    def __call__(self, x, alpha=None, bytes=False):
        import numpy as np
        if _forward_seen is not None:
            _forward_seen.hit = True
        tab = self._exact()
        if tab is None:
            tab = self._table()
        if tab is not None:
            return _lookup(tab, x, alpha, bytes, lut=self._ext_lut(tab))
        scalar = isinstance(x, (int, float))
        xs = [float(x)] if scalar else [float(v) for v in np.asarray(x).ravel().tolist()]
        out = []
        for v in xs:
            c = self._color(min(1.0, max(0.0, v)))
            r, g, b = int(c[1:3], 16) / 255, int(c[3:5], 16) / 255, int(c[5:7], 16) / 255
            out.append((r, g, b, 1.0 if alpha is None else float(alpha)))
        return out[0] if scalar else np.array(out)

    def _color(self, t):
        return _colormap(t, self.name)

    def _ext_lut(self, tab=None):
        """matplotlib's _lut: the table of N colors, then its under, over and bad entries, made at the first use and
        kept (made again only when the table is), the extremes set since applied to it; a map without a table
        (the base class) has none, matplotlib's NotImplementedError"""
        if tab is None:
            tab = self._exact()
            if tab is None:
                tab = self._table()
            if tab is None:
                raise NotImplementedError("Abstract class only")
        if self._xlut is None or self._xlut[0] is not tab:
            self._xlut = (tab, _ext_table(tab, self._empty_under()))
            self._apply_extremes()
        return self._xlut[1]

    def _apply_extremes(self):
        if self._xlut is not None:
            _set_extremes(self._xlut[1], self._rgba_bad, self._rgba_under, self._rgba_over)

    def _set_extremes(self, bad=None, under=None, over=None):
        if bad is not None:
            self.set_bad(bad)
        if under is not None:
            self.set_under(under)
        if over is not None:
            self.set_over(over)

    # (matplotlib's extremes: a color (and alpha) as to_rgba takes it, applied to the table made already; get_* its
    # entry of the table, as an array)
    def set_bad(self, color="k", alpha=None):
        self._rgba_bad = _extreme_rgba(color, alpha)
        self._apply_extremes()

    def set_under(self, color="k", alpha=None):
        self._rgba_under = _extreme_rgba(color, alpha)
        self._apply_extremes()

    def set_over(self, color="k", alpha=None):
        self._rgba_over = _extreme_rgba(color, alpha)
        self._apply_extremes()

    def get_bad(self):
        import numpy as np
        lut = self._ext_lut()
        return np.array(lut[-1], dtype=float)

    def get_under(self):
        import numpy as np
        lut = self._ext_lut()
        return np.array(lut[-3], dtype=float)

    def get_over(self):
        import numpy as np
        lut = self._ext_lut()
        return np.array(lut[-2], dtype=float)

    def with_extremes(self, *, bad=None, under=None, over=None):
        # (a copy with the extremes given set, as matplotlib's)
        new = self.copy()
        new._set_extremes(bad, under, over)
        return new

    def __copy__(self):
        # (as matplotlib's __copy__, which copy.copy and copy() both use: the attributes shared, the table with its
        # extremes the copy's own, so one set on the copy leaves this one as it was)
        cls = self.__class__
        new = cls.__new__(cls)
        new.__dict__.update(self.__dict__)
        if self._xlut is not None:
            new._xlut = (self._xlut[0], self._xlut[1].copy())
        return new

    def copy(self):
        return self.__copy__()

    def _table(self):
        """a custom colormap's table of N colors, RGBA (None: none)"""
        return None

    def _empty_under(self):
        # (an empty table's "under" and "over" color, matplotlib's lut as its _init started it: zeros for a list)
        return (0.0, 0.0, 0.0, 0.0)

    def reversed(self, name=None):
        # (one of matplotlib's own by name: its reversal, also its own, "_r", or its table reversed under the name
        # given (viridis_r's "viridis_r_r"); a bare Colormap has none, as matplotlib's base class)
        from _graphics import cmap_size, cmap_table
        if type(self) is not Colormap or not isinstance(self.name, str) or cmap_size(self.name) is None:
            raise NotImplementedError()
        if name is None and cmap_size(self.name + "_r") is not None:
            return Colormap(self.name + "_r")
        return ListedColormap(list(reversed(cmap_table(self.name))), name=self.name + "_r" if name is None else name)

    def resampled(self, lutsize):
        # (one of matplotlib's listed colormaps: its table sampled at linspace(0, 1, lutsize), the name kept, as its
        # ListedColormap.resampled; the segment ones re-evaluate segment data Sagebrush's tables don't carry)
        from _graphics import cmap_size
        if type(self) is not Colormap or not isinstance(self.name, str) or cmap_size(self.name) is None:
            raise NotImplementedError()
        if self.name in _LISTED_BUILTINS:
            import numpy as np
            return ListedColormap(self(np.linspace(0, 1, lutsize)), name=self.name)
        raise NotImplementedError("Colormap.resampled: matplotlib's own segment colormaps (%s) resampled to another "
                                  "number of colors are not supported in Sagebrush yet" % self.name)

    def _table_color(self, t):
        # (a custom colormap's color at t for drawing: its table's entry, as a CSS color, each channel rounded to a
        # byte, as _graphics.colormap draws a built-in one)
        r, g, b, a = _lookup(self._table(), float(t), None, False)
        v = (round(float(r) * 255), round(float(g) * 255), round(float(b) * 255))
        # (an entry's alpha below 1 drawn too, as pyplot draws a color with alpha: "rgba(r, g, b, a)")
        if float(a) < 1:
            return "rgba(%d, %d, %d, %s)" % (v[0], v[1], v[2], ("%.6f" % float(a)).rstrip("0").rstrip(".") or "0")
        return "#%02x%02x%02x" % v


def _extreme_rgba(color, alpha):
    # (a color pair with an alpha given too is refused, as matplotlib's set_bad, set_under and set_over)
    if alpha is not None and isinstance(color, tuple) and len(color) == 2 and isinstance(color[1], _Real):
        raise ValueError("'alpha' cannot be given together with a (color, alpha) pair %r" % (color,))
    return to_rgba(color, alpha)


def _ext_table(tab, fill):
    """the table of N colors (RGB, or RGBA with each color's own alpha) as matplotlib's lut, N + 3 rows: the
    colors, then the under, over and bad entries, those still the table's starting fill"""
    import numpy as np
    n = len(tab)
    lut = np.empty((n + 3, 4))
    lut[:] = fill
    if n:
        t = np.array(tab, dtype=float)
        lut[:n, :3] = t[:, :3]
        lut[:n, 3] = t[:, 3] if t.shape[1] == 4 else 1.0
    return lut


def _set_extremes(lut, bad, under, over):
    """matplotlib's extremes into its lut, in its order: under (None: the first entry), over (None: the last), then
    bad; an empty table's first and last entries are its under entry and its bad one as they were"""
    n = len(lut) - 3
    lut[n] = lut[0] if under is None else under
    lut[n + 1] = lut[n - 1] if over is None else over
    lut[n + 2] = bad


def _lookup(tab, x, alpha, bytes, under=(0.0, 0.0, 0.0, 0.0), lut=None):
    """matplotlib's lookup in a table of N colors (RGB, or RGBA with each color's own alpha), as its
    _get_rgba_and_mask: an integer is an index, a float t the entry floor(N t), N t computed in t's own dtype (1
    itself the last entry); below the range the first, at or above N the last, both found before any cast to an
    integer, so a uint64 past int64's range is above it, not wrapped; NaN (0, 0, 0, 0).  alpha (a number, or an
    array of the input's shape) clipped to [0, 1], NaN kept, replaces every entry's but NaN's, else the table's;
    bytes: each value times 255, truncated, as uint8; the result of the input's shape (a scalar's a tuple).  An
    empty table (N 0) has only matplotlib's extremes: its "under" and "over" colors are the table's starting fill
    (under), copied before the "bad" color is set, so every value but NaN takes it.  lut: the table with its
    extremes (_ext_table, _set_extremes) when a colormap keeps one"""
    import numpy as np
    if lut is None:
        lut = _ext_table(tab, under)
        _set_extremes(lut, (0.0, 0.0, 0.0, 0.0), None, None)
    n = len(lut) - 3
    arr = np.asarray(x)
    if arr.dtype.kind == "f":
        xa = arr * arr.dtype.type(n)
        bad = np.isnan(xa)
        xa = np.where(xa == n, n - 1, np.where(bad, 0, xa))
        top = xa >= n
        low = xa < 0
    elif arr.dtype.kind == "c":
        # (complex values, as numpy orders them (the real part, then the imaginary one) against 0 and N, not
        # scaled; NaN in either part bad; the index the real part truncated, as matplotlib's cast)
        re_, im_ = np.real(arr).astype(float), np.imag(arr).astype(float)
        bad = np.isnan(re_) | np.isnan(im_)
        top = ~bad & ((re_ > n) | ((re_ == n) & (im_ >= 0)))
        low = ~bad & ((re_ < 0) | ((re_ == 0) & (im_ < 0)))
        xa = np.where(bad, 0, re_)
    else:
        bad = np.zeros(arr.shape, dtype=bool)
        top = arr >= n
        xa = np.where(top, 0, arr)
        low = xa < 0
    idx = np.where(low | top, 0, xa).astype(np.int64)
    # (an index at N that isn't above the table (a complex value at N with a negative imaginary part): matplotlib's
    # "under" color, entry N of its table)
    idx = np.where(low | (idx >= n), n, idx)
    idx = np.where(top, n + 1, idx)
    idx = np.where(bad, n + 2, idx)
    if bytes:
        lut = (lut * 255).astype(np.uint8)
    res = lut[idx]
    if alpha is not None:
        alpha = np.clip(alpha, 0, 1)
        if bytes:
            alpha = alpha * 255
        if alpha.shape not in [(), idx.shape]:
            raise ValueError(f"alpha is array-like but its shape {alpha.shape} does not match that of X {idx.shape}")
        res[..., -1] = alpha
        # (a bad color of all zeros stays so, as matplotlib's; one set keeps the alpha given)
        if (lut[-1] == 0).all():
            if arr.ndim == 0:
                if bad:
                    res[:] = 0
            else:
                res[bad] = (0, 0, 0, 0)
    return tuple(res) if arr.ndim == 0 else res


class ListedColormap(Colormap):
    """A colormap of a list of colors, each a band of equal width."""

    def __init__(self, colors, name="unnamed", N=None, *, bad=None, under=None, over=None):
        if N is None:
            if isinstance(colors, str):
                # (one color string: matplotlib's N is its length, every entry that color)
                cs = [colors] * len(colors)
            else:
                # (only the number of colors now: the colors are read at the first lookup; an iterator has no len,
                # matplotlib's TypeError)
                cs = [None] * len(colors)
        elif isinstance(colors, str):
            cs = [colors] * N
        elif _iterable(colors):
            # (N, matplotlib's deprecated argument: the colors cycled, or cut, to N)
            cs = list(itertools.islice(itertools.cycle(colors), N))
        else:
            cs = [float(colors)] * N
        # (the colors converted when the table is first used, as matplotlib's _init: a bad one raises there)
        self._cs, self._rgba = cs, None
        # (matplotlib keeps the colors as given, unless N cycled or cut them to a list)
        self.colors = colors if N is None else cs
        super().__init__(name, len(cs), bad=bad, under=under, over=over)

    def _table(self):
        if self._rgba is None:
            # (the colors as they are now, as matplotlib's _init reads self.colors: a list changed, or colors replaced,
            # before the first lookup is used so; a string or colors N cycled are the list made from them)
            cs = self.colors
            if isinstance(cs, str):
                # (one color string: matplotlib's to_rgba_array of it, one color ('none' none at all), or its
                # ValueError)
                if cs.lower() == "none":
                    cs = []
                else:
                    try:
                        to_rgba(cs)
                    except ValueError:
                        raise ValueError("%r is not a valid color value." % cs) from None
                    cs = [cs]
            else:
                pair = isinstance(cs, tuple) and len(cs) == 2 and isinstance(cs[1], _Real)
                # (a boolean array is no color: its values numpy booleans, matplotlib's error for each)
                bool_array = getattr(cs, "dtype", None) is not None and cs.dtype.kind == "b"
                cs = cs.tolist() if hasattr(cs, "tolist") else list(cs)
                # (one RGB or RGBA tuple (booleans numbers too), or such a 1-D array, or one (color, alpha) pair: one
                # color, as matplotlib's to_rgba_array)
                if pair:
                    cs = [tuple(cs)]
                elif bool_array and cs:
                    # (an empty one is no colors at all, as matplotlib's)
                    v = cs[0]
                    # (as matplotlib's to_rgba takes each entry: a row of one row is that row; one of another length
                    # than 3 or 4 its length error, else the entry refused as it was)
                    w = v[0] if isinstance(v, list) and len(v) == 1 and isinstance(v[0], list) else v
                    if isinstance(w, list) and len(w) not in (3, 4):
                        raise ValueError("RGBA sequence should have length 3 or 4")

                    def body(x):
                        # (numpy's repr of a boolean array's values: each 5 wide, nested rows bracketed)
                        return "[%s]" % ", ".join(body(e) if isinstance(e, list) else "%5s" % e for e in x)
                    raise ValueError("Invalid RGBA argument: %s" % (
                        "array(%s)" % body(v) if isinstance(v, list) else "np.%s_" % v))
                elif len(cs) in (3, 4) and all(isinstance(v, _Real) for v in cs):
                    cs = [tuple(cs)]
            # (each color as it is: a list of two is no (color, alpha) pair, matplotlib's length error; another
            # sequence (a UserList) its values as a list)
            rgba = [to_rgba(c if isinstance(c, (str, tuple, list)) or hasattr(c, "tolist") or not _iterable(c) else list(c))
                    for c in cs]
            # (into the table of the N colors the map was made with: one color fills it (none of an empty one),
            # another number is numpy's broadcasting error, as matplotlib's _init)
            if len(rgba) == 1:
                rgba = rgba * self.N
            elif len(rgba) != self.N:
                raise ValueError("could not broadcast input array from shape (%d,4) into shape (%d,4)" % (len(rgba), self.N))
            self._rgba = rgba
        return self._rgba

    def _color(self, t):
        return self._table_color(t)

    def resampled(self, lutsize):
        import numpy as np
        return ListedColormap(self(np.linspace(0, 1, lutsize)), name=self.name)

    def reversed(self, name=None):
        if name is None:
            name = self.name + "_r"
        return ListedColormap(list(reversed(self.colors)), name=name)


def _create_lookup_table(N, data, gamma=1.0):
    """matplotlib's table of N values of one channel: from rows (x, y0, y1), x from 0 to 1 increasing, a value
    between x[i-1] and x[i] interpolated linearly from y1[i-1] to y0[i], sampled at linspace(0, 1, N) ** gamma (N 1:
    y0 at x 1); or a callable's values there; clipped to [0, 1]"""
    import numpy as np
    if callable(data):
        xind = np.linspace(0, 1, N) ** gamma
        return np.clip(np.array(data(xind), dtype=float), 0, 1)
    try:
        adata = np.array(data)
    except Exception as err:
        raise TypeError("data must be convertible to an array") from err
    if adata.ndim != 2 or adata.shape[1] != 3:
        raise ValueError("'data' must be 2D with shape (N, 3), but your input has shape %s" % (adata.shape,))
    x, y0, y1 = adata[:, 0], adata[:, 1], adata[:, 2]
    if x[0] != 0. or x[-1] != 1.0:
        raise ValueError("data mapping points must start with x=0 and end with x=1")
    if (np.diff(x) < 0).any():
        raise ValueError("data mapping points must have x in increasing order")
    if N == 1:
        lut = np.array(y0[-1])
    else:
        x = x * (N - 1)
        xind = (N - 1) * np.linspace(0, 1, N) ** gamma
        ind = np.searchsorted(x, xind)[1:-1]
        distance = (xind[1:-1] - x[ind - 1]) / (x[ind] - x[ind - 1])
        lut = np.concatenate([[y1[0]], distance * (y0[ind] - y1[ind - 1]) + y1[ind - 1], [y0[-1]]])
    return np.clip(lut, 0.0, 1.0)


class LinearSegmentedColormap(Colormap):
    """A colormap of linear segments: segmentdata's 'red', 'green', 'blue' and optional 'alpha', each rows
    (x, y0, y1) or a callable, made into a table of N colors when first used (matplotlib's)."""

    def __init__(self, name, segmentdata, N=256, gamma=1.0, *, bad=None, under=None, over=None):
        super().__init__(name, N, bad=bad, under=under, over=over)
        self.monochrome = False
        self._segmentdata = segmentdata
        self._gamma = gamma
        self._lut = None

    @staticmethod
    def from_list(name, colors, N=256, gamma=1.0, *, bad=None, under=None, over=None):
        import numpy as np
        if not _iterable(colors):
            raise ValueError("colors must be iterable")
        cs = colors.tolist() if hasattr(colors, "tolist") else list(colors)
        try:
            # (a list of colors, evenly spaced on [0, 1])
            rgba = [to_rgba(c if isinstance(c, str) else tuple(c)) for c in cs]
            vals = np.linspace(0, 1, len(cs))
        except Exception as e:
            # (else a list of (value, color) pairs)
            try:
                _vals, _colors = itertools.zip_longest(*cs)
            except Exception as e2:
                raise e2 from e
            vals = np.asarray(_vals)
            if np.min(vals) < 0 or np.max(vals) > 1 or np.any(np.diff(vals) < 0):
                raise ValueError("the values passed in the (value, color) pairs must increase monotonically from 0 to 1.")
            rgba = [to_rgba(c if isinstance(c, str) else tuple(c)) for c in _colors]
        r, g, b, a = (np.array([c[j] for c in rgba], dtype=float) for j in range(4))
        cdict = {"red": np.column_stack([vals, r, r]), "green": np.column_stack([vals, g, g]),
                 "blue": np.column_stack([vals, b, b]), "alpha": np.column_stack([vals, a, a])}
        return LinearSegmentedColormap(name, cdict, N, gamma, bad=bad, under=under, over=over)

    def _table(self):
        # (matplotlib's _init: red, green and blue at gamma, alpha at gamma 1, or 1 without one)
        if self._lut is None:
            import numpy as np
            lut = np.ones((self.N, 4))
            for j, key, gamma in ((0, "red", self._gamma), (1, "green", self._gamma), (2, "blue", self._gamma),
                                  (3, "alpha", 1)):
                if j == 3 and "alpha" not in self._segmentdata:
                    break
                col = _create_lookup_table(self.N, self._segmentdata[key], gamma)
                if np.ndim(col) == 1 and len(col) != self.N:
                    # (rows give 2 values at N 0: NumPy's error assigning them, as matplotlib's _init raises)
                    raise ValueError("could not broadcast input array from shape (%d,) into shape (%d,)" % (len(col), self.N))
                lut[:, j] = col
            self._lut = lut.tolist()
        return self._lut

    def _color(self, t):
        return self._table_color(t)

    def _empty_under(self):
        # (matplotlib's _init starts the segment table at ones)
        return (1.0, 1.0, 1.0, 1.0)

    def set_gamma(self, gamma):
        # (as matplotlib's set_gamma, which runs _init at once: the table and its extremes made again now, an empty
        # one's over entry its bad entry as it is now, not as it is when the map is next used)
        self._gamma = gamma
        self._lut = None
        self._ext_lut()

    def resampled(self, lutsize):
        # (matplotlib's: the same segments at lutsize entries, its gamma not carried)
        return LinearSegmentedColormap(self.name, self._segmentdata, lutsize)

    def reversed(self, name=None):
        if name is None:
            name = self.name + "_r"
        data_r = {key: ((lambda x, f=data: f(1 - x)) if callable(data) else
                        [(1.0 - x, y1, y0) for x, y0, y1 in reversed(data)])
                  for key, data in self._segmentdata.items()}
        return LinearSegmentedColormap(name, data_r, self.N, self._gamma)


def _sanitize_extrema(ex):
    # (a bound as matplotlib keeps it: a NumPy scalar's .item(), anything else a float; Normalize(0, 10).vmin is 0.0)
    if ex is None:
        return ex
    try:
        return ex.item()
    except AttributeError:
        return float(ex)


def _iterable(v):
    # (np.iterable's test)
    try:
        iter(v)
    except TypeError:
        return False
    return True


class _Callbacks:
    """matplotlib's CallbackRegistry of the one signal "changed": a method kept by a weak reference to its object, any
    other function itself; a copy or a pickle has none"""

    def __init__(self):
        self._fns, self._n, self._off = {}, 0, 0

    def __reduce__(self):
        return (_Callbacks, ())

    @staticmethod
    def _check(signal):
        if signal != "changed":
            raise ValueError("%r is not a valid value for signal. Supported values are 'changed'" % (signal,))

    def connect(self, signal, func):
        self._check(signal)
        owner = getattr(func, "__self__", None)
        if owner is None or not hasattr(func, "__func__"):
            entry = (None, func)
        else:
            import weakref
            entry = (weakref.ref(owner), func.__func__)
        # (one connected already keeps its number, and is called once, as matplotlib's)
        for cid, kept in self._fns.items():
            if kept == entry:
                return cid
        cid, self._n = self._n, self._n + 1
        self._fns[cid] = entry
        return cid

    def disconnect(self, cid):
        self._fns.pop(cid, None)

    def process(self, signal, *args):
        self._check(signal)
        if self._off:
            return
        for cid, (ref, func) in list(self._fns.items()):
            if ref is None:
                func(*args)
                continue
            owner = ref()
            if owner is None:
                self._fns.pop(cid, None)
            else:
                func(owner, *args)

    def blocked(self, *, signal=None):
        if signal is not None:
            self._check(signal)
        return _Blocked(self)


class _Blocked:
    def __init__(self, callbacks):
        self._cb = callbacks

    def __enter__(self):
        self._cb._off += 1

    def __exit__(self, *exc):
        self._cb._off -= 1


class _Mappable:
    """What a norm and a colormap color (matplotlib's ScalarMappable, and the images and scatters that are one): each
    set later, or the norm's own bounds, is told to the mappable (changed) and by it to its colorbar"""

    _the_norm = _the_cmap = _norm_cid = _A = colorbar = None

    @property
    def callbacks(self):
        cb = self.__dict__.get("_cb")
        if cb is None:
            cb = self.__dict__["_cb"] = _Callbacks()
        return cb

    @property
    def norm(self):
        return self._the_norm

    @norm.setter
    def norm(self, norm):
        if norm is None:
            norm = Normalize()
        elif isinstance(norm, str):
            if norm not in ("linear", "log"):
                raise NotImplementedError("norm=%r: only 'linear' and 'log' are supported by Sagebrush's matplotlib" % norm)
            norm = Normalize() if norm == "linear" else LogNorm()
        elif not hasattr(norm, "autoscale_None"):
            raise TypeError("'norm' must be an instance of matplotlib.colors.Norm, str or None, not a %s"
                            % type(norm).__name__)
        old = self._the_norm
        if norm is old:
            return
        if self._norm_cid is not None:
            old.callbacks.disconnect(self._norm_cid)
        self._the_norm = norm
        cb = getattr(norm, "callbacks", None)  # (a norm of one's own that is no Normalize may have none)
        self._norm_cid = None if cb is None else cb.connect("changed", self.changed)
        if old is not None:
            self.changed()

    def set_norm(self, norm):
        self.norm = norm

    @property
    def cmap(self):
        return self._the_cmap

    @cmap.setter
    def cmap(self, cmap):
        from matplotlib.cm import _cmap, _colormaps
        cmap = _cmap(cmap)
        old = self._the_cmap
        self._the_cmap = cmap if isinstance(cmap, Colormap) else _colormaps.get_cmap(cmap)
        if old is not None:
            self.changed()

    def set_cmap(self, cmap):
        self.cmap = cmap

    def get_cmap(self):
        return self.cmap

    def get_clim(self):
        return (self.norm.vmin, self.norm.vmax)

    def set_clim(self, vmin=None, vmax=None):
        if vmax is None:
            try:
                vmin, vmax = vmin
            except (TypeError, ValueError):
                pass
        norm = self.norm
        cb, old = getattr(norm, "callbacks", None), (norm.vmin, norm.vmax)
        with (_Callbacks() if cb is None else cb).blocked():
            if vmin is not None:
                norm.vmin = vmin
            if vmax is not None:
                norm.vmax = vmax
        if old != (norm.vmin, norm.vmax):
            if cb is None:
                self.changed()
            else:
                cb.process("changed")

    def get_array(self):
        return self._A

    def _scaling(self):
        """the values the norm's limits are taken from"""
        import numpy as np
        if self.get_array() is None:
            raise TypeError("You must first set_array for mappable")
        full = np.asarray(self.get_array())
        fin = np.isfinite(full) if full.dtype.kind == "f" else None
        if fin is None or fin.all():
            # (every value finite, or none at all: the array as it is, its shape kept for a custom norm)
            return full
        if fin.any():
            # (the finite values; sagebrush has no masked arrays, so they come flattened)
            return full[fin]
        # (values, none finite: matplotlib's wholly masked array, whose bounds are 0, as zeros in its shape and dtype
        # (float32 kept), through the norm's own autoscale_None (TwoSlopeNorm's adjustments, a subclass's own))
        return np.zeros(full.shape, dtype=full.dtype)

    def autoscale(self):
        """The norm's limits set to the array's smallest and largest value"""
        self.norm.autoscale(self._scaling())

    def autoscale_None(self):
        """The norm's limits not set yet set from the array"""
        self.norm.autoscale_None(self._scaling())

    def changed(self):
        """Tell the callbacks, a colorbar's among them, that the mappable has changed"""
        self.callbacks.process("changed", self)


class Normalize:
    """matplotlib's linear map of [vmin, vmax] onto [0, 1]: bounds autoscaled from the first data they are missing
    for, equal bounds mapping everything to 0, clip (the instance's or the call's) clipping to [vmin, vmax] first.
    The result is a plain array (matplotlib's is a masked array of the same values and dtype)."""

    def __init__(self, vmin=None, vmax=None, clip=False):
        self.vmin = vmin
        self.vmax = vmax
        self.clip = clip

    def __setattr__(self, name, value):
        # (a bound kept as matplotlib's setters keep it; a new one told to the callbacks)
        if name in ("vmin", "vmax"):
            value = _sanitize_extrema(value)
        told = "_cb" in self.__dict__ and name in ("vmin", "vmax", "clip", "_vcenter")
        old = self.__dict__.get(name) if told else None
        object.__setattr__(self, name, value)
        if told and (value is not old if value is None or old is None else value != old):
            self._changed()

    @property
    def callbacks(self):
        """what is told of a change of the norm (signal 'changed'), as matplotlib's Norm.callbacks"""
        cb = self.__dict__.get("_cb")
        if cb is None:
            cb = self.__dict__["_cb"] = _Callbacks()
        return cb

    def _changed(self):
        self.callbacks.process("changed")

    @staticmethod
    def process_value(value):
        # ((value as a float array of its own, is_scalar): float dtypes kept, integers and booleans promoted to at
        # least float32, as matplotlib's process_value)
        import numpy as np
        is_scalar = not _iterable(value)
        if is_scalar:
            value = [value]
        data = np.asarray(value)
        dtype = data.dtype
        if np.issubdtype(dtype, np.integer) or dtype == np.bool_:
            dtype = np.promote_types(dtype, np.float32)
        return np.array(data, dtype=dtype), is_scalar

    def __call__(self, value, clip=None):
        import numpy as np
        if clip is None:
            clip = self.clip
        result, is_scalar = self.process_value(value)
        # (missing bounds: the data's minimum and maximum, kept for later calls, as matplotlib's autoscale_None)
        if self.vmin is None or self.vmax is None:
            self.autoscale_None(result)
        (vmin,), _ = self.process_value(self.vmin)
        (vmax,), _ = self.process_value(self.vmax)
        if vmin == vmax:
            result.fill(0)
        elif vmin > vmax:
            raise ValueError("minvalue must be less than or equal to maxvalue")
        else:
            if clip:
                result = np.clip(result, vmin, vmax)
            # (in place, as matplotlib's: the result keeps the value's dtype)
            np.subtract(result, vmin, out=result)
            np.true_divide(result, vmax - vmin, out=result)
        if is_scalar:
            result = result[0]
        return result

    # (matplotlib's private name, kept for callers of the old one)
    _process_value = process_value

    def scaled(self):
        """whether both vmin and vmax are set"""
        return self.vmin is not None and self.vmax is not None

    def autoscale(self, A):
        """vmin and vmax set to A's minimum and maximum"""
        with self.callbacks.blocked():
            self.vmin = self.vmax = None
            self.autoscale_None(A)
        self._changed()

    def autoscale_None(self, A):
        """vmin and vmax, where not set, set to A's minimum and maximum (an empty A sets neither)"""
        import numpy as np
        A = np.asarray(A)
        if self.vmin is None and A.size:
            self.vmin = A.min()
        if self.vmax is None and A.size:
            self.vmax = A.max()

    def inverse(self, value):
        """the value in [vmin, vmax] that normalizes to value: vmin + value (vmax - vmin)"""
        import numpy as np
        if not self.scaled():
            raise ValueError("Not invertible until both vmin and vmax are set")
        (vmin,), _ = self.process_value(self.vmin)
        (vmax,), _ = self.process_value(self.vmax)
        if _iterable(value):
            return vmin + np.asarray(value) * (vmax - vmin)
        return vmin + value * (vmax - vmin)


class LogNorm(Normalize):
    """matplotlib's LogNorm: [vmin, vmax] mapped onto [0, 1] on a log10 scale, a nonpositive value masked (nan
    here: Sagebrush has no masked arrays), the bounds autoscaled from the positive data only"""

    def __call__(self, value, clip=None):
        import numpy as np
        value, is_scalar = self.process_value(value)
        if self.vmin is None or self.vmax is None:
            self.autoscale_None(value)
        if self.vmin > self.vmax:
            raise ValueError("vmin must be less or equal to vmax")
        if self.vmin == self.vmax:
            # (an array even for a scalar, shape (1,), as matplotlib's returns it before unwrapping one)
            return np.full_like(value, 0)
        if clip is None:
            clip = self.clip
        if clip:
            value = np.clip(value, self.vmin, self.vmax)
        with np.errstate(divide="ignore", invalid="ignore"):
            t_value = np.log10(value)
            t_vmin, t_vmax = np.log10(np.array([self.vmin, self.vmax], dtype=float))
        if not (np.isfinite(t_vmin) and np.isfinite(t_vmax)):
            raise ValueError("Invalid vmin or vmax")
        # (as matplotlib's in-place t_value -= t_vmin; t_value /= (t_vmax - t_vmin): each step in float64, cast back
        # to the value's dtype, so a float32 value stays float32)
        dt = t_value.dtype
        t_value = (t_value.astype(float) - t_vmin).astype(dt)
        t_value = (t_value.astype(float) / (t_vmax - t_vmin)).astype(dt)
        # (matplotlib masks what isn't finite there, a nonpositive value's log: nan here)
        t_value = np.where(np.isfinite(t_value), t_value, np.nan)
        return t_value[0] if is_scalar else t_value

    def inverse(self, value):
        import numpy as np
        if not self.scaled():
            raise ValueError("Not invertible until scaled")
        if self.vmin > self.vmax:
            raise ValueError("vmin must be less or equal to vmax")
        with np.errstate(divide="ignore", invalid="ignore"):
            t_vmin, t_vmax = np.log10(np.array([self.vmin, self.vmax], dtype=float))
        if not (np.isfinite(t_vmin) and np.isfinite(t_vmax)):
            raise ValueError("Invalid vmin or vmax")
        value, is_scalar = self.process_value(value)
        # (matplotlib's inverse log transform for base 10: exp(v ln 10))
        out = np.exp((value * (t_vmax - t_vmin) + t_vmin) * np.log(10.0))
        return out[0] if is_scalar else out

    def autoscale_None(self, A):
        # (the bounds from the values with a finite log10, the positive ones; none: matplotlib's masked constant,
        # whose data is 0)
        # (the values themselves, integers kept: matplotlib's bounds are their .item(), 1 not 1.0)
        import numpy as np
        A = np.asarray(A)
        with np.errstate(divide="ignore", invalid="ignore"):
            ok = np.isfinite(np.log10(A.astype(float)))
        inside = A[ok] if A.ndim else (A.reshape(1)[ok.reshape(1)])
        if inside.size == 0:
            inside = np.array(0.0)
        super().autoscale_None(inside)


class TwoSlopeNorm(Normalize):
    """matplotlib's TwoSlopeNorm: [vmin, vcenter] onto [0, 0.5] and [vcenter, vmax] onto [0.5, 1], each linearly;
    beyond the bounds -inf and inf"""

    def __init__(self, vcenter, vmin=None, vmax=None):
        super().__init__(vmin=vmin, vmax=vmax)
        self._vcenter = vcenter
        if vcenter is not None and vmax is not None and vcenter >= vmax:
            raise ValueError("vmin, vcenter, and vmax must be in ascending order")
        if vcenter is not None and vmin is not None and vcenter <= vmin:
            raise ValueError("vmin, vcenter, and vmax must be in ascending order")

    @property
    def vcenter(self):
        return self._vcenter

    @vcenter.setter
    def vcenter(self, value):
        self._vcenter = value

    def autoscale_None(self, A):
        super().autoscale_None(A)
        if self.vmin >= self.vcenter:
            self.vmin = self.vcenter - (self.vmax - self.vcenter)
        if self.vmax <= self.vcenter:
            self.vmax = self.vcenter + (self.vcenter - self.vmin)

    def __call__(self, value, clip=None):
        import numpy as np
        result, is_scalar = self.process_value(value)
        self.autoscale_None(result)
        if not self.vmin <= self.vcenter <= self.vmax:
            raise ValueError("vmin, vcenter, vmax must increase monotonically")
        result = np.interp(result, [self.vmin, self.vcenter, self.vmax], [0, 0.5, 1], left=-np.inf, right=np.inf)
        if is_scalar:
            result = np.atleast_1d(result)[0]
        return result

    def inverse(self, value):
        import numpy as np
        if not self.scaled():
            raise ValueError("Not invertible until both vmin and vmax are set")
        (vmin,), _ = self.process_value(self.vmin)
        (vmax,), _ = self.process_value(self.vmax)
        (vcenter,), _ = self.process_value(self.vcenter)
        return np.interp(value, [0, 0.5, 1], [vmin, vcenter, vmax], left=-np.inf, right=np.inf)


class BoundaryNorm(Normalize):
    """matplotlib's BoundaryNorm: a value's bin among the boundaries, as a colormap index spread over ncolors
    (int16); below the first boundary -1, at or above the last ncolors (ncolors - 1 with clip); extend 'min',
    'max' or 'both' adds a bin beyond either end"""

    def __init__(self, boundaries, ncolors, clip=False, *, extend="neither"):
        import numpy as np
        if clip and extend != "neither":
            raise ValueError("'clip=True' is not compatible with 'extend'")
        super().__init__(vmin=boundaries[0], vmax=boundaries[-1], clip=clip)
        self.boundaries = np.asarray(boundaries)
        self.N = len(self.boundaries)
        if self.N < 2:
            raise ValueError("You must provide at least 2 boundaries (1 region) but you passed in %r" % (boundaries,))
        self.Ncmap = ncolors
        self.extend = extend
        self._n_regions = self.N - 1
        self._offset = 0
        if extend in ("min", "both"):
            self._n_regions += 1
            self._offset = 1
        if extend in ("max", "both"):
            self._n_regions += 1
        if self._n_regions > self.Ncmap:
            raise ValueError("There are %d color bins including extensions, but ncolors = %d; ncolors must equal or "
                             "exceed the number of bins" % (self._n_regions, ncolors))

    def __call__(self, value, clip=None):
        import numpy as np
        if clip is None:
            clip = self.clip
        xx, is_scalar = self.process_value(value)
        # (the values in their own dtype, float32 kept: compared with vmin and vmax there, as matplotlib's)
        xx = np.atleast_1d(xx)
        if clip:
            xx = np.clip(xx, self.vmin, self.vmax)
            max_col = self.Ncmap - 1
        else:
            max_col = self.Ncmap
        # (numpy.digitize's refusal of boundaries neither increasing nor decreasing)
        b = self.boundaries.astype(float).tolist()
        # (as numpy.digitize checks them: the first two that differ give the direction, then no pair against it, each
        # comparison with NaN false, so a NaN boundary passes; repeated infinities are in order)
        i = 1
        while i < len(b) and b[i] == b[i - 1]:
            i += 1
        if i < len(b):
            up = b[i - 1] < b[i]
            if any((x > y) if up else (x < y) for x, y in zip(b[i:], b[i + 1:])):
                raise ValueError("bins must be monotonically increasing or decreasing")
        # (numpy.digitize, NaN sorting after every number as numpy sorts it: a NaN value past every boundary, a NaN
        # boundary past every number)
        bb = self.boundaries.astype(float)
        up = i >= len(b) or b[i - 1] < b[i]
        xf = np.asarray(xx, dtype=float)
        xnan = np.isnan(xf)
        if not np.isnan(bb).any():
            # (a binary search, side 'right', of the boundaries in increasing order; a NaN value past them all)
            pos = np.searchsorted(bb if up else bb[::-1], np.where(xnan, 0.0, xf), side="right")
            pos = np.where(xnan, len(b), pos)
            if not up:
                pos = len(b) - pos
        else:
            # (a NaN boundary: each value counted against each boundary, NaN past every number)
            xv, bnan = xf[..., None], np.isnan(bb)
            pos = np.sum(xnan[..., None] | (~bnan & (bb <= xv)), axis=-1)
            if not up:
                pos = len(b) - pos
        iret = pos - 1 + self._offset
        if self.Ncmap > self._n_regions:
            if self._n_regions == 1:
                iret = np.where(iret == 0, (self.Ncmap - 1) // 2, iret)
            else:
                iret = (self.Ncmap - 1) / (self._n_regions - 1) * iret
        iret = iret.astype(np.int16)
        iret = np.where(xx < self.vmin, -1, iret).astype(np.int16)
        if not -32768 <= max_col <= 32767:
            # (numpy's refusal to store a Python int past int16 there, whether any value is at the top or not)
            raise OverflowError("Python integer %d out of bounds for int16" % max_col)
        iret = np.where(xx >= self.vmax, max_col, iret).astype(np.int16)
        if is_scalar:
            return int(iret[0])
        return iret

    def inverse(self, value):
        raise ValueError("BoundaryNorm is not invertible")


# the CSS named colors, which matplotlib's names are (CSS Color Module Level 4: _graphics.CSS_COLORS), their hex
# digits in upper case as matplotlib's
CSS4_COLORS = {n: h.upper() for n, h in _CSS_COLORS.items()}


# matplotlib's Tableau colors (its color cycle; "tab:grey" is only in the map of names, below)
TABLEAU_COLORS = {"tab:" + n: h for n, h in zip(
    ["blue", "orange", "green", "red", "purple", "brown", "pink", "gray", "olive", "cyan"], _TAB10)}

# matplotlib's one-letter colors
BASE_COLORS = {"b": (0, 0, 1), "g": (0, 0.5, 0), "r": (1, 0, 0), "c": (0, 0.75, 0.75), "m": (0.75, 0, 0.75),
               "y": (0.75, 0.75, 0), "k": (0, 0, 0), "w": (1, 1, 1)}

# matplotlib's map of every color name to its color (get_named_colors_mapping, ColorConverter.colors), later ones over
# earlier ones: the CSS ones, the Tableau ones, the one-letter ones (not the xkcd ones: not in sagebrush). to_rgba
# looks names up in it, so a name added to it is a color.
_colors_full_map = {}
_colors_full_map.update(CSS4_COLORS)
_colors_full_map.update(TABLEAU_COLORS)
_colors_full_map["tab:grey"] = TABLEAU_COLORS["tab:gray"]
_colors_full_map.update(BASE_COLORS)
# (its own entries, to tell a name added or changed there from a built-in one)
_BUILTIN_NAMED = dict(_colors_full_map)


def get_named_colors_mapping():
    """the map of every color name to its color, as matplotlib's (the same dict each time)"""
    return _colors_full_map


def _named(c):
    """the name c's entry in the map of names, as to_rgba finds it (as it is, then in lower case unless it is one
    letter), and its key; (None, None) for no name there"""
    if c in _colors_full_map:
        return _colors_full_map[c], c
    if len(c) != 1 and c.lower() in _colors_full_map:
        return _colors_full_map[c.lower()], c.lower()
    return None, None


def _named_changed(c):
    """whether the string c is a name whose color in the map of names is not its built-in one (a name added there,
    or one given another color): what the drawing must take from to_rgba's numbers, not as CSS"""
    named, key = _named(c)
    return named is not None and _BUILTIN_NAMED.get(key) is not named


def _hex_rgba(h, c):
    """"#rgb", "#rgba", "#rrggbb" or "#rrggbbaa" (ASCII hex digits only:
    no sign, space or other digit), as matplotlib reads them"""
    if not _re.fullmatch(r"#[0-9a-fA-F]+", h):
        raise ValueError("Invalid RGBA argument: %r" % (c,))
    if len(h) in (4, 5):
        h = "#" + "".join(d + d for d in h[1:])
    if len(h) not in (7, 9):
        raise ValueError("Invalid hex color specifier: %r" % (c,))
    v = tuple(int(h[i:i + 2], 16) / 255 for i in range(1, len(h), 2))
    return v if len(v) == 4 else v + (1.0,)


def _cycle_colors():
    """the colors of rcParams' axes.prop_cycle when it is set to other than
    matplotlib's, or None (then "C0".."C9" are tab10's)"""
    import matplotlib
    cyc = matplotlib.rcParams._given("axes.prop_cycle")
    return cyc.by_key()["color"] if cyc is not None and len(cyc) else None


def to_rgba(c, alpha=None):
    """c as (r, g, b, a) in 0..1, as matplotlib's: a name, hex string, 'C<n>',
    a gray level, a sequence or array of 3 or 4 values (kept as they are), or
    a (color, alpha) pair; alpha, if given, replaces the color's"""
    if isinstance(c, tuple) and len(c) == 2 and isinstance(c[1], _Real):  # (a color and its alpha)
        if alpha is None:
            c, alpha = c
        else:
            c = c[0]
    orig = c
    if alpha is not None and not 0 <= alpha <= 1:
        raise ValueError("'alpha' must be between 0 and 1, inclusive")
    if isinstance(c, str):
        lc = c.lower()
        if lc == "none":
            return (0.0, 0.0, 0.0, 0.0)
        # (a name, as it is, then in lower case unless it is one letter, in the map of names: its color)
        named = _named(c)[0]
        if _re.fullmatch(r"C[0-9]+", c):  # (the color cycle's, round and round)
            cyc = _cycle_colors()
            if cyc is None:
                rgba = _hex_rgba(_TAB10[int(c[1:]) % 10], c)[:3] + (1,)
            else:
                # (the entry read as to_rgba reads it, its own alpha kept, as matplotlib's: 'red' (1.0, 0.0, 0.0, 1.0),
                # (1, 0, 0) an int 1; only the default cycle's an int 1)
                rgba = to_rgba(cyc[int(c[1:]) % len(cyc)])
            return rgba if alpha is None else rgba[:3] + (alpha,)
        elif named is None and lc.startswith("xkcd:"):
            raise NotImplementedError("the xkcd colors (%r) are not supported by sagebrush's matplotlib" % (c,))
        elif named is not None and not isinstance(named, str):
            # (an RGB(A) sequence, as the one-letter colors': its numbers, read below; never a (color, alpha) pair,
            # as matplotlib's, nor another name)
            c = named
        else:
            s = c if named is None else named
            if s.startswith("#"):
                rgba = _hex_rgba(s, c)
            else:
                try:  # (a gray level)
                    g = float(s)
                except ValueError:
                    raise ValueError("Invalid RGBA argument: %r" % (c,)) from None
                if not 0 <= g <= 1:
                    raise ValueError("Invalid string grayscale value %r. Value must be within 0-1 range" % (c,))
                rgba = (g, g, g, 1.0)
            return rgba if alpha is None else rgba[:3] + (alpha,)
    if getattr(getattr(c, "dtype", None), "kind", None) == "b":
        # (a boolean array: its values numpy booleans, which are not numbers to matplotlib)
        raise ValueError("Invalid RGBA argument: %r" % (orig,))
    if hasattr(c, "tolist") and getattr(c, "ndim", 1) == 2 and c.shape[0] == 1:
        c = c.reshape(-1)  # (an array of one color)
    if hasattr(c, "tolist"):
        c = c.tolist()
    if not isinstance(c, (tuple, list)):
        raise ValueError("Invalid RGBA argument: %r" % (orig,))
    if len(c) not in (3, 4):
        raise ValueError("RGBA sequence should have length 3 or 4")
    if not all(isinstance(v, _Real) for v in c):  # (Fraction, numpy scalars...)
        raise ValueError("Invalid RGBA argument: %r" % (orig,))
    rgba = tuple(float(v) for v in c)
    if len(rgba) == 3 and alpha is None:
        alpha = 1
    if alpha is not None:
        rgba = rgba[:3] + (alpha,)
    if any(v < 0 or v > 1 for v in rgba):  # (nan passes, as in matplotlib)
        raise ValueError("RGBA values should be within 0-1 range")
    return rgba


def to_rgb(c):
    return to_rgba(c)[:3]


def to_hex(c, keep_alpha=False):
    rgba = to_rgba(c)
    return "#" + "".join("%02x" % round(v * 255) for v in (rgba if keep_alpha else rgba[:3]))


def to_rgba_array(c, alpha=None):
    """c, one color or a sequence of them, as an (n, 4) array of RGBA, as matplotlib's; alpha, a number or one per
    color, replaces each one's; 'none' is no colors. An (n, 3) or (n, 4) integer or float array keeps its dtype (an
    alpha put in an integer one is truncated, as numpy's assignment), as does a list of RGBA rows (integers stay
    integers); one color with a sequence of alphas is one row per alpha (none for an empty one: shape (0,))."""
    import numpy as np
    if isinstance(c, tuple) and len(c) == 2 and isinstance(c[1], _Real):  # (a color and its alpha)
        if alpha is None:
            c, alpha = c
        else:
            c = c[0]
    if _iterable(alpha):
        alpha = np.asarray(alpha).ravel()
    if isinstance(c, np.ndarray) and c.dtype.kind in "if" and c.ndim == 2 and c.shape[1] in (3, 4):
        if _iterable(alpha):
            if c.shape[0] == 1 and alpha.shape[0] > 1:
                c = np.tile(c, (alpha.shape[0], 1))
            elif c.shape[0] != alpha.shape[0]:
                raise ValueError("The number of colors must match the number of alpha values if there are more "
                                 "than one of each.")
        if c.shape[1] == 3:
            result = np.column_stack([c, np.zeros(len(c))])
            result[:, -1] = alpha if alpha is not None else 1.0
        else:
            result = c.copy()
            if alpha is not None:
                result[:, -1] = alpha
        if np.any((result < 0) | (result > 1)):
            raise ValueError("RGBA values should be within 0-1 range")
        return result
    if isinstance(c, str) and c.lower() == "none":
        return np.zeros((0, 4), float)
    # (one color: any pair given an alpha is matplotlib's (color, alpha), its first entry that color, so two RGBA
    # rows in a tuple with an alpha are the first row at that alpha)
    one = c[0] if isinstance(c, tuple) and len(c) == 2 and alpha is not None else c
    try:
        if _iterable(alpha):
            return np.array([to_rgba(one, a) for a in alpha], float)
        return np.array([to_rgba(one, alpha)], float)
    except TypeError:
        pass
    except ValueError as e:
        if e.args == ("'alpha' must be between 0 and 1, inclusive",):
            raise
    if isinstance(c, str):
        raise ValueError("%r is not a valid color value." % (c,))
    if len(c) == 0:
        return np.zeros((0, 4), float)
    seq = isinstance(c, (list, tuple))
    lens = {len(cc) if isinstance(cc, (list, tuple)) else -1 for cc in c} if seq else None
    if lens == {3}:  # (rows of numbers, as they are)
        rgba = np.column_stack([c, np.ones(len(c))])
    elif lens == {4}:
        rgba = np.array(c)
    else:
        rgba = np.array([to_rgba(cc) for cc in c])
    if alpha is not None:
        al = np.asarray(alpha, dtype=float)
        if al.ndim == 1 and al.size not in (1, len(rgba)):
            # (NumPy's own message for this assignment, as matplotlib's to_rgba_array raises it)
            raise ValueError("could not broadcast input array from shape (%d,) into shape (%d,)" % (al.size, len(rgba)))
        rgba[:, 3] = alpha
        if seq:  # (an explicit alpha does not make 'none' visible)
            for i, cc in enumerate(c):
                if isinstance(cc, str) and cc == "none":
                    rgba[i, 3] = 0
    return rgba


class ColorConverter:
    """matplotlib's, kept for old code: colors is the map of names (get_named_colors_mapping's), and its
    conversions are the module's functions"""
    colors = _colors_full_map
    to_rgb = staticmethod(to_rgb)
    to_rgba = staticmethod(to_rgba)
    to_rgba_array = staticmethod(to_rgba_array)


colorConverter = ColorConverter()


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
