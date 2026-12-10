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


class Colormap:
    # (the colors below the range, above it and for NaN: None the table's first and last entries, as matplotlib's
    # default; set by set_under, set_over and set_bad)
    _rgba_under = None
    _rgba_over = None
    _rgba_bad = (0.0, 0.0, 0.0, 0.0)
    # (under, over and bad as matplotlib's table holds them: None until its first use)
    _ext = None

    def __init__(self, name="custom", N=256):
        self.name, self.N = name, N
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
        tab = self._exact()
        if tab is None:
            tab = self._table()
        if tab is not None:
            return _lookup(tab, x, alpha, bytes, self._empty_under(), *self._extremes())
        scalar = isinstance(x, (int, float))
        xs = [float(x)] if scalar else [float(v) for v in np.asarray(x).ravel().tolist()]
        out = []
        under, over, bad = self._extremes()
        for v in xs:
            # (the under, over or bad color, else the color at the value)
            ex = bad if v != v else under if v < 0 else over if v > 1 else None
            if ex is not None:
                out.append(tuple(ex[:3]) + (ex[3] if alpha is None else float(alpha),))
                continue
            c = self._color(min(1.0, max(0.0, v)))
            r, g, b = int(c[1:3], 16) / 255, int(c[3:5], 16) / 255, int(c[5:7], 16) / 255
            out.append((r, g, b, 1.0 if alpha is None else float(alpha)))
        return out[0] if scalar else np.array(out)

    def _set_extreme(self, which, color, alpha):
        # (matplotlib 3.11's setters, pending deprecation in favour of with_extremes)
        import warnings
        warnings.warn("The set_%s function will be deprecated in a future version. Use cmap.with_extremes(%s=...) or "
                      "Colormap(%s=...) instead." % (which, which, which), PendingDeprecationWarning, stacklevel=3)
        # (checked before anything is kept, as matplotlib's to_rgba((color, alpha)): a color that is itself a pair,
        # or of booleans, refused; an alpha array only of no dimensions)
        if not isinstance(color, str) and hasattr(color, "__len__") and len(color) == 2:
            raise ValueError("RGBA sequence should have length 3 or 4")
        if getattr(color, "dtype", None) is not None and color.dtype.kind == "b":
            raise ValueError("Invalid RGBA argument: %r" % (color,))
        if getattr(alpha, "ndim", None) is not None:
            if alpha.ndim:
                raise ValueError("setting an array element with a sequence. The requested array would exceed the "
                                 "maximum number of dimension of 1.")
            alpha = float(alpha)
        setattr(self, "_rgba_" + which, tuple(float(v) for v in to_rgba(color, alpha)))
        if self._ext is not None:
            self._set_extremes()

    def _extremes(self):
        """(under, over, bad) RGBA as matplotlib's table holds them: set when it is first used, and again by each
        setter after that"""
        if self._ext is None:
            fill = tuple(float(v) for v in self._empty_under())
            self._ext = (fill, fill, fill)
            self._set_extremes()
        return self._ext

    def _set_extremes(self):
        # (as matplotlib's _set_extremes: under and over unset the table's first and last colors; an empty table's
        # under its own row as it was, its over the row before it, which holds the bad color it last set)
        tab = self._exact()
        if tab is None:
            tab = self._table()
        if tab is None:
            first, last = (self._fallback_rgba(t) for t in (0.0, 1.0))
        elif len(tab):
            first, last = (tuple(float(v) for v in c[:3]) + (float(c[3]) if len(c) == 4 else 1.0,)
                           for c in (tab[0], tab[-1]))
        else:
            first, last = self._ext[0], self._ext[2]
        self._ext = (first if self._rgba_under is None else self._rgba_under,
                     last if self._rgba_over is None else self._rgba_over, self._rgba_bad)

    def _fallback_rgba(self, t):
        c = self._color(t)
        return (int(c[1:3], 16) / 255, int(c[3:5], 16) / 255, int(c[5:7], 16) / 255, 1.0)

    def set_bad(self, color="k", alpha=None):
        """the color for NaN (masked) values"""
        self._set_extreme("bad", color, alpha)

    def set_under(self, color="k", alpha=None):
        """the color for values below the range (an extend='min' or 'both' colorbar's lower tip)"""
        self._set_extreme("under", color, alpha)

    def set_over(self, color="k", alpha=None):
        """the color for values above the range (an extend='max' or 'both' colorbar's upper tip)"""
        self._set_extreme("over", color, alpha)

    def get_bad(self):
        import numpy as np
        return np.array(self._extremes()[2])

    def get_under(self):
        import numpy as np
        return np.array(self._extremes()[0])

    def get_over(self):
        import numpy as np
        return np.array(self._extremes()[1])

    def _color(self, t):
        return _colormap(t, self.name)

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


def _lookup(tab, x, alpha, bytes, fill=(0.0, 0.0, 0.0, 0.0), under=None, over=None, bad=(0.0, 0.0, 0.0, 0.0)):
    """matplotlib's lookup in a table of N colors (RGB, or RGBA with each color's own alpha), as its
    _get_rgba_and_mask: an integer is an index, a float t the entry floor(N t), N t computed in t's own dtype (1
    itself the last entry); below the range the first, at or above N the last, both found before any cast to an
    integer, so a uint64 past int64's range is above it, not wrapped; NaN (0, 0, 0, 0).  alpha (a number, or an
    array of the input's shape) clipped to [0, 1], NaN kept, replaces every entry's but NaN's, else the table's;
    bytes: each value times 255, truncated, as uint8; the result of the input's shape (a scalar's a tuple).  An
    empty table (N 0) has only matplotlib's extremes: its "under" and "over" colors are the table's starting fill,
    copied before the "bad" color is set, so every value but NaN takes it.  under, over and bad: the colors
    set_under, set_over and set_bad gave (under and over None: the first and last entries), after the table as
    matplotlib's lut (entries N, N + 1 and N + 2); with alpha a "bad" color of all zeros stays so"""
    import numpy as np
    n = len(tab)
    lut = np.zeros((n + 3, 4))
    if n == 0:
        lut[:] = fill
    else:
        t = np.array(tab, dtype=float)
        lut[:n, :3] = t[:, :3]
        lut[:n, 3] = t[:, 3] if t.shape[1] == 4 else 1.0
        lut[n], lut[n + 1] = lut[0], lut[n - 1]
    if under is not None:
        lut[n] = under
    if over is not None:
        lut[n + 1] = over
    lut[n + 2] = bad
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
        if not lut[-1].any():
            if arr.ndim == 0:
                if bad:
                    res[:] = 0
            else:
                res[bad] = (0, 0, 0, 0)
    return tuple(res) if arr.ndim == 0 else res


class ListedColormap(Colormap):
    """A colormap of a list of colors, each a band of equal width."""

    def __init__(self, colors, name="unnamed", N=None):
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
        super().__init__(name, len(cs))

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

    def __init__(self, name, segmentdata, N=256, gamma=1.0):
        super().__init__(name, N)
        self.monochrome = False
        self._segmentdata = segmentdata
        self._gamma = gamma
        self._lut = None

    @staticmethod
    def from_list(name, colors, N=256, gamma=1.0):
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
        return LinearSegmentedColormap(name, cdict, N, gamma)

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
        # (the table made again, its extremes too, as matplotlib's _init)
        self._gamma = gamma
        self._lut = self._ext = None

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


class Normalize:
    """matplotlib's linear map of [vmin, vmax] onto [0, 1]: bounds autoscaled from the first data they are missing
    for, equal bounds mapping everything to 0, clip (the instance's or the call's) clipping to [vmin, vmax] first.
    The result is a plain array (matplotlib's is a masked array of the same values and dtype)."""

    def __init__(self, vmin=None, vmax=None, clip=False):
        self.vmin = vmin
        self.vmax = vmax
        self.clip = clip

    def __setattr__(self, name, value):
        # (a bound kept as matplotlib's setters keep it)
        object.__setattr__(self, name, _sanitize_extrema(value) if name in ("vmin", "vmax") else value)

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
        self.vmin = self.vmax = None
        self.autoscale_None(A)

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


# the CSS named colors, which matplotlib's names are (CSS Color Module Level 4: _graphics.CSS_COLORS)
CSS4_COLORS = dict(_CSS_COLORS)


# matplotlib's Tableau colors (its color cycle), each also with "grey"
TABLEAU_COLORS = {"tab:" + n: h for n, h in zip(
    ["blue", "orange", "green", "red", "purple", "brown", "pink", "gray", "olive", "cyan"], _TAB10)}
TABLEAU_COLORS["tab:grey"] = TABLEAU_COLORS["tab:gray"]

# matplotlib's one-letter colors
BASE_COLORS = {"b": (0, 0, 1), "g": (0, 0.5, 0), "r": (1, 0, 0), "c": (0, 0.75, 0.75), "m": (0.75, 0, 0.75),
               "y": (0.75, 0.75, 0), "k": (0, 0, 0), "w": (1, 1, 1)}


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
        if c in BASE_COLORS:
            rgba = tuple(float(v) for v in BASE_COLORS[c]) + (1,)
        elif _re.fullmatch(r"C[0-9]+", c):  # (the color cycle's, round and round)
            cyc = _cycle_colors()
            if cyc is None:
                rgba = _hex_rgba(_TAB10[int(c[1:]) % 10], c)[:3] + (1,)
            else:
                rgba = to_rgba(cyc[int(c[1:]) % len(cyc)])[:3] + (1,)
        elif lc.startswith("xkcd:"):
            raise NotImplementedError("the xkcd colors (%r) are not supported by sagebrush's matplotlib" % (c,))
        elif lc in TABLEAU_COLORS or lc in CSS4_COLORS:  # (names in any case)
            rgba = _hex_rgba(TABLEAU_COLORS.get(lc) or CSS4_COLORS[lc], c)
        elif c.startswith("#"):
            rgba = _hex_rgba(c, c)
        else:
            try:  # (a gray level)
                g = float(c)
            except ValueError:
                raise ValueError("Invalid RGBA argument: %r" % (c,)) from None
            if not 0 <= g <= 1:
                raise ValueError("Invalid string grayscale value %r. Value must be within 0-1 range" % (c,))
            rgba = (g, g, g, 1.0)
        return rgba if alpha is None else rgba[:3] + (alpha,)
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


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
