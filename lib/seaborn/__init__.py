"""seaborn: the subset a course's labs call (distribution, categorical, relational and matrix plots), drawn with
Sagebrush's matplotlib.pyplot: set/set_theme/set_style/set_context/set_palette, color_palette, despine,
reset_defaults, histplot, displot, kdeplot, stripplot, swarmplot, boxplot, violinplot, barplot (each category's mean
with seaborn's bootstrap confidence interval, hue side by side), lineplot, scatterplot (a hue variable's levels in
the color cycle or a palette, a numeric hue along seaborn's cubehelix colormap), jointplot, heatmap (seaborn's rocket
and icefire colormaps, annotations, a colorbar) and load_dataset (seaborn's example datasets, read from seaborn's data
repository through the folder's data snapshot), with seaborn 0.13.2's statistics (NumPy's "auto" bins, Scott's-rule
Gaussian KDE, Tukey boxes). Anything else raises NotImplementedError naming it; plots look like seaborn's, not pixel
for pixel."""

import builtins as _builtins
import math as _math

import numpy as np
import matplotlib as _mpl
import matplotlib.pyplot as plt

__version__ = "0.13.2"

# seaborn's "deep" palette, its default color cycle
_DEEP = ["#4c72b0", "#dd8452", "#55a868", "#c44e52", "#8172b3",
         "#937860", "#da8bc3", "#8c8c8c", "#ccb974", "#64b5cd"]

# (the parameters seaborn's set_style sets, and so the only ones its rc= may override)
_STYLE_KEYS = ("axes.facecolor", "axes.edgecolor", "axes.grid", "axes.axisbelow", "axes.labelcolor", "figure.facecolor",
               "grid.color", "grid.linestyle", "text.color", "xtick.color", "ytick.color", "xtick.direction",
               "ytick.direction", "lines.solid_capstyle", "patch.edgecolor", "patch.force_edgecolor", "image.cmap",
               "font.family", "font.sans-serif", "xtick.bottom", "xtick.top", "ytick.left", "ytick.right",
               "axes.spines.left", "axes.spines.bottom", "axes.spines.right", "axes.spines.top")

_STYLES = {"darkgrid": "seaborn-v0_8-darkgrid", "whitegrid": "seaborn-v0_8-whitegrid", "dark": "seaborn-v0_8-dark",
           "white": "seaborn-v0_8-white", "ticks": "seaborn-v0_8-ticks"}


def _unsupported(name):
    return NotImplementedError("seaborn.%s is not in Sagebrush yet (what is: set, set_theme, set_style, set_context, "
                               "set_palette, color_palette, despine, reset_defaults, reset_orig, histplot, displot, "
                               "kdeplot, stripplot, swarmplot, boxplot, violinplot, barplot, lineplot, scatterplot, "
                               "relplot, FacetGrid, jointplot, heatmap, load_dataset, get_dataset_names)" % name)


def __getattr__(name):
    if name.startswith("__"):
        raise AttributeError(name)
    raise _unsupported(name)


# ---------------------------------------------------------------- themes

def set_theme(context="notebook", style="darkgrid", palette="deep", font="sans-serif", font_scale=1, color_codes=True,
              rc=None):
    # (seaborn's order: the context, the style, the palette, then the overrides)
    set_context(context, font_scale)
    set_style(style)
    if palette is not None:
        set_palette(palette)
    if rc:
        # (set_theme's overrides: every key, after the style, as seaborn applies them)
        plt.rcParams.update(rc)


def set(*args, **kw):
    """seaborn.set, set_theme's old name."""
    set_theme(*args, **kw)


def set_style(style=None, rc=None):
    if style is None:
        if rc:
            plt.rcParams.update({k: v for k, v in rc.items() if k in _STYLE_KEYS})
        return
    if style not in _STYLES:
        raise ValueError("style must be one of %s" % ", ".join(_STYLES))
    import warnings
    with warnings.catch_warnings():
        # (Sagebrush's note about style settings it doesn't draw yet: seaborn's set prints nothing)
        warnings.filterwarnings("ignore", message="Sagebrush does not draw")
        plt.style.use(_STYLES[style])
        if rc:
            # (set_style's overrides: only the style's own parameters, as seaborn's)
            plt.rcParams.update({k: v for k, v in rc.items() if k in _STYLE_KEYS})


# (seaborn 0.13's plotting_context: these sizes at the notebook scale, times the context's scale, the text sizes times
# font_scale as well)
_CONTEXT_BASE = {"axes.linewidth": 1.25, "grid.linewidth": 1, "lines.linewidth": 1.5, "lines.markersize": 6,
                 "patch.linewidth": 1, "xtick.major.width": 1.25, "ytick.major.width": 1.25, "xtick.minor.width": 1,
                 "ytick.minor.width": 1, "xtick.major.size": 6, "ytick.major.size": 6, "xtick.minor.size": 4,
                 "ytick.minor.size": 4}
_CONTEXT_TEXT = {"font.size": 12, "axes.labelsize": 12, "axes.titlesize": 12, "xtick.labelsize": 11,
                 "ytick.labelsize": 11, "legend.fontsize": 11, "legend.title_fontsize": 12}
_CONTEXTS = {"paper": 0.8, "notebook": 1.0, "talk": 1.5, "poster": 2.0}


def set_context(context=None, font_scale=1, rc=None):
    """The scale of a plot's text and lines, as seaborn's plotting_context: "paper", "notebook" (seaborn's default),
    "talk" or "poster", font_scale scaling its text sizes further; or a dict of these parameters; None keeps the
    current ones. rc overrides any of them (only these, as seaborn's)."""
    keys = tuple(_CONTEXT_BASE) + tuple(_CONTEXT_TEXT)
    if context is None:
        values = {}
    elif isinstance(context, dict):
        values = dict(context)
    else:
        if context not in _CONTEXTS:
            raise ValueError("context must be in %s" % ", ".join(_CONTEXTS))
        scale = _CONTEXTS[context]
        values = {k: v * scale for k, v in _CONTEXT_BASE.items()}
        values.update({k: v * scale * font_scale for k, v in _CONTEXT_TEXT.items()})
    if rc:
        values.update({k: v for k, v in rc.items() if k in keys})
    plt.rcParams.update(values)


# seaborn's named palettes (its colors, as seaborn/palettes.py lists them)
_PALETTES = {
    "deep": _DEEP,
    "muted": ["#4878d0", "#ee854a", "#6acc64", "#d65f5f", "#956cb4", "#8c613c", "#dc7ec0", "#797979", "#d5bb67",
              "#82c6e2"],
    "pastel": ["#a1c9f4", "#ffb482", "#8de5a1", "#ff9f9b", "#d0bbff", "#debb9b", "#fab0e4", "#cfcfcf", "#fffea3",
               "#b9f2f0"],
    "bright": ["#023eff", "#ff7c00", "#1ac938", "#e8000b", "#8b2be2", "#9f4800", "#f14cc1", "#a3a3a3", "#ffc400",
               "#00d7ff"],
    "dark": ["#001c7f", "#b1400d", "#12711c", "#8c0800", "#591e71", "#592f0d", "#a23582", "#3c3c3c", "#b8850a",
             "#006374"],
    "colorblind": ["#0173b2", "#de8f05", "#029e73", "#d55e00", "#cc78bc", "#ca9161", "#fbafe4", "#949494", "#ece133",
                   "#56b4e9"],
}


def _rgb(c):
    from matplotlib.colors import to_rgb
    return tuple(float(v) for v in to_rgb(c))


def _desaturate(color, prop):
    import colorsys
    r, g, b = _rgb(color)
    h, l, s = colorsys.rgb_to_hls(r, g, b)
    return colorsys.hls_to_rgb(h, l, s * prop)


# (seaborn's "deep6", "muted6", ...: the six colors of each palette that matplotlib's old six-color cycle had)
for _k in list(_PALETTES):
    _PALETTES[_k + "6"] = [_PALETTES[_k][i] for i in (0, 2, 3, 4, 8, 9)]
del _k

# matplotlib's qualitative colormaps and their sizes, as seaborn's MPL_QUAL_PALS: a palette of n of them is the
# first n colors (n at most the size), each the colormap at linspace(0, 1, size)[i]
_MPL_QUAL = {"tab10": 10, "tab20": 20, "tab20b": 20, "tab20c": 20, "Set1": 9, "Set2": 8, "Set3": 12, "Accent": 8,
             "Paired": 12, "Pastel1": 9, "Pastel2": 8, "Dark2": 8}

# (seaborn's own colormaps: rocket and icefire are here, as seaborn/cm.py lists them; the others not yet)
_SEABORN_CMAPS = ("rocket", "mako", "flare", "crest", "vlag", "icefire")


def _palette_refused(palette):
    return _unsupported("color_palette(%r) (its palettes here: seaborn's deep, muted, pastel, bright, dark and "
                        "colorblind (and their 6-color forms), hls, husl, ch: cubehelix strings, light:, dark: and "
                        "blend: strings, rocket and icefire, matplotlib's colormaps (a name_d form too) and lists of "
                        "colors; not yet mako, flare, crest or vlag)" % (palette,))


def _blend_table(colors, n=256):
    """matplotlib's LinearSegmentedColormap.from_list(colors) as its table of n RGB colors: each channel linearly
    interpolated between the colors, evenly spaced over [0, 1] (_create_lookup_table, ported from Matplotlib
    3.11.1's colors.py, matplotlib License)."""
    rgb = np.array([_rgb(c) for c in colors], dtype=float)
    x = np.linspace(0, 1, len(colors)) * (n - 1)
    xind = (n - 1) * np.linspace(0, 1, n)
    ind = np.searchsorted(x, xind)[1:-1]
    distance = (xind[1:-1] - x[ind - 1]) / (x[ind] - x[ind - 1])
    chans = []
    for k in range(3):
        y = rgb[:, k]
        lut = np.concatenate([[y[0]], distance * (y[ind] - y[ind - 1]) + y[ind - 1], [y[-1]]])
        chans.append(np.clip(lut, 0.0, 1.0).tolist())
    return list(zip(*chans))


def _mpl_palette(name, n):
    """seaborn's mpl_palette: n colors of a colormap, the first n of a qualitative one (as _MPL_QUAL), else evenly
    spaced inside it (linspace(0, 1, n + 2)[1:-1]); name_d is the map's first two colors blended into #333333 (_r_d
    the other way)."""
    if name.endswith("_d"):
        sub = name[:-2]
        rev = sub.endswith("_r")
        if rev:
            sub = sub[:-2]
        cols = list(color_palette(sub, 2)) + [_rgb("#333333")]
        cmap = _Cmap(_blend_table(cols[::-1] if rev else cols))
    else:
        base = name[:-2] if name.endswith("_r") else name
        if base in _SEABORN_CMAPS:
            if base not in ("rocket", "icefire"):
                raise _palette_refused(name)
            cmap = _Cmap(_seaborn_cmap(name))
        else:
            from matplotlib import colormaps
            if name not in colormaps:
                raise ValueError("%r is not a valid palette name" % (name,))
            from _graphics import cmap_table
            tab = cmap_table(name)
            if tab is None:
                mc = colormaps[name]
                cmap = lambda t: mc(t)
            else:
                cmap = _Cmap([tuple(float(v) for v in c[:3]) for c in tab])
    if name in _MPL_QUAL:
        bins = np.linspace(0, 1, _MPL_QUAL[name])[:n]
    else:
        bins = np.linspace(0, 1, int(n) + 2)[1:-1]
    return [tuple(float(v) for v in cmap(float(t))[:3]) for t in bins.tolist()]


def _hls_palette(n, h=.01, l=.6, s=.65):
    """seaborn's hls_palette: n hues evenly spaced from h around the HLS circle, at lightness l and saturation s."""
    import colorsys
    hues = np.linspace(0, 1, int(n) + 1)[:-1]
    hues += h
    hues %= 1
    hues -= hues.astype(int)
    return [tuple(float(v) for v in colorsys.hls_to_rgb(hi, l, s)) for hi in hues.tolist()]


# (HUSL, the color space of seaborn's husl, light and dark palettes: the conversions seaborn uses, ported from
# husl-python 2.1.0 as seaborn 0.13.2 vendors it in seaborn/external/husl.py, MIT License, Copyright (c) 2015
# Alexei Boronine)
_HUSL_M = ((3.2406, -1.5372, -0.4986), (-0.9689, 1.8758, 0.0415), (0.0557, -0.2040, 1.0570))
_HUSL_M_INV = ((0.4124, 0.3576, 0.1805), (0.2126, 0.7152, 0.0722), (0.0193, 0.1192, 0.9505))
_HUSL_REF_U, _HUSL_REF_V = 0.19784, 0.46834


def _husl_max_chroma(L, H):
    hrad = _math.radians(H)
    sinH, cosH = _math.sin(hrad), _math.cos(hrad)
    sub1 = _math.pow(L + 16, 3.0) / 1560896.0
    sub2 = sub1 if sub1 > 0.008856 else L / 903.3
    result = float("inf")
    for m1, m2, m3 in _HUSL_M:
        top = (0.99915 * m1 + 1.05122 * m2 + 1.14460 * m3) * sub2
        rbottom = 0.86330 * m3 - 0.17266 * m2
        lbottom = 0.12949 * m3 - 0.38848 * m1
        bottom = (rbottom * sinH + lbottom * cosH) * sub2
        for t in (0.0, 1.0):
            C = L * (top - 1.05122 * t) / (bottom + 0.17266 * sinH * t)
            if 0.0 < C < result:
                result = C
    return result


def _husl_to_rgb(h, s, l):
    """A HUSL color (hue in degrees, saturation and lightness 0 to 100) as RGB, clipped to [0, 1] as seaborn's."""
    if l > 99.9999999:
        L, C = 100, 0.0
    elif l < 0.00000001:
        L, C = 0.0, 0.0
    else:
        L, C = l, _husl_max_chroma(l, h) / 100.0 * s
    # (LCh to Luv to XYZ to RGB)
    hrad = _math.radians(h)
    U, V = _math.cos(hrad) * C, _math.sin(hrad) * C
    if L == 0:
        xyz = [0.0, 0.0, 0.0]
    else:
        t = (L + 16.0) / 116.0
        Y = _math.pow(t, 3.0) if _math.pow(t, 3.0) > 0.008856 else (116.0 * t - 16.0) / 903.3
        varU = U / (13.0 * L) + _HUSL_REF_U
        varV = V / (13.0 * L) + _HUSL_REF_V
        X = 0.0 - (9.0 * Y * varU) / ((varU - 4.0) * varV - varU * varV)
        Z = (9.0 * Y - (15.0 * varV * Y) - (varV * X)) / (3.0 * varV)
        xyz = [X, Y, Z]
    out = []
    for row in _HUSL_M:
        c = sum(a * b for a, b in zip(row, xyz))
        c = 12.92 * c if c <= 0.0031308 else 1.055 * _math.pow(c, 1.0 / 2.4) - 0.055
        out.append(float(np.clip(c, 0, 1)))
    return tuple(out)


def _rgb_to_husl(r, g, b):
    """An RGB color as HUSL (hue, saturation, lightness)."""
    lin = [_math.pow((c + 0.055) / 1.055, 2.4) if c > 0.04045 else c / 12.92 for c in (r, g, b)]
    X, Y, Z = (sum(a * b for a, b in zip(row, lin)) for row in _HUSL_M_INV)
    if X == Y == Z == 0.0:
        L = U = V = 0.0
    else:
        varU = (4.0 * X) / (X + (15.0 * Y) + (3.0 * Z))
        varV = (9.0 * Y) / (X + (15.0 * Y) + (3.0 * Z))
        L = 116.0 * (_math.pow(Y, 1.0 / 3.0) if Y > 0.008856 else 7.787 * Y + 16.0 / 116.0) - 16.0
        if L == 0.0:
            U = V = 0.0
        else:
            U, V = 13.0 * L * (varU - _HUSL_REF_U), 13.0 * L * (varV - _HUSL_REF_V)
    C = _math.pow(_math.pow(U, 2) + _math.pow(V, 2), 1.0 / 2.0)
    H = _math.degrees(_math.atan2(V, U))
    if H < 0.0:
        H = 360.0 + H
    if L > 99.9999999:
        return H, 0.0, 100.0
    if L < 0.00000001:
        return H, 0.0, 0.0
    return H, C / _husl_max_chroma(L, H) * 100.0, L


def _husl_palette(n, h=.01, s=.9, l=.65):
    """seaborn's husl_palette: n hues evenly spaced from h around the HUSL circle, at saturation s and lightness l."""
    hues = np.linspace(0, 1, int(n) + 1)[:-1]
    hues += h
    hues %= 1
    hues *= 359
    return [_husl_to_rgb(hi, s * 99, l * 99) for hi in hues.tolist()]


def _light_dark_table(color, reverse, light):
    """seaborn's light_palette (light=True) or dark_palette as a colormap's table: color blended from a gray of its
    hue (HUSL lightness 95 or 15, 15% of its saturation), or the other way with reverse."""
    rgb = _rgb(color)
    hue, sat, _ = _rgb_to_husl(*rgb)
    gray = _husl_to_rgb(hue, .15 * sat, 95 if light else 15)
    return _blend_table([rgb, gray] if reverse else [gray, rgb])


def _light_dark_args(palette):
    # ("light:<color>" or "dark:<color>", "_r" at the end reversed, as seaborn's color_palette reads them)
    kind, color = palette.split(":")
    reverse = color.endswith("_r")
    return (color[:-2] if reverse else color), reverse, kind == "light"


def _cubehelix_palette(n, start=0, rot=.4, gamma=1.0, hue=0.8, light=.85, dark=.15, reverse=False):
    """seaborn's cubehelix_palette (as a list): n colors of the cubehelix colormap from light to dark."""
    lut = _cubehelix_lut(start, rot, gamma, hue)
    pal = [lut[min(255, max(0, int(x * 256)))] for x in np.linspace(light, dark, int(n)).tolist()]
    return pal[::-1] if reverse else pal


def color_palette(palette=None, n_colors=None, desat=None, as_cmap=False):
    """A list of RGB tuples, as seaborn's: the current color cycle (palette=None), a seaborn palette's name ("deep",
    ..., "deep6", ...), "hls", "husl", a "ch:" cubehelix, "light:", "dark:" or "blend:" string, seaborn's rocket or
    icefire, a matplotlib colormap's name (a qualitative one's first colors, another's evenly spaced inside it), or
    a list of colors; n_colors of them (a named palette's own number, else 6, unless given), cycled, desat times as
    saturated."""
    if as_cmap:
        raise _unsupported("color_palette(as_cmap=True)")
    if palette is None:
        cols = [_rgb(c) for c in plt.rcParams["axes.prop_cycle"].by_key()["color"]]
    elif isinstance(palette, str):
        if n_colors is None:
            # (a qualitative palette's own number of colors, else 6, as seaborn's QUAL_PALETTE_SIZES)
            n_colors = len(_PALETTES[palette]) if palette in _PALETTES else _MPL_QUAL.get(palette, 6)
        if palette in _PALETTES:
            cols = [_rgb(c) for c in _PALETTES[palette]]
        elif palette == "hls":
            cols = _hls_palette(n_colors)
        elif palette == "husl":
            cols = _husl_palette(n_colors)
        elif palette.startswith(("light:", "dark:")):
            color, reverse, light = _light_dark_args(palette)
            tab = _Cmap(_light_dark_table(color, reverse, light))
            cols = [tuple(tab(t)) for t in np.linspace(0, 1, int(n_colors)).tolist()]
        elif palette.lower() == "jet":
            raise ValueError("No.")
        elif palette.startswith("ch:"):
            cols = _cubehelix_palette(n_colors, **_cubehelix_args(palette))
        elif palette.startswith("blend:"):
            _, spec = palette.split(":")
            tab = _Cmap(_blend_table(spec.split(",")))
            cols = [tuple(tab(t)) for t in np.linspace(0, 1, int(n_colors)).tolist()]
        else:
            try:
                cols = _mpl_palette(palette, n_colors)
            except (ValueError, KeyError):
                raise ValueError("%r is not a valid palette name" % (palette,)) from None
    else:
        cols = [_rgb(c) for c in palette]
    if n_colors is not None:
        cols = [cols[i % len(cols)] for i in range(n_colors)]
    if desat is not None:
        cols = [_desaturate(c, desat) for c in cols]
    return _Palette(cols)


class _Palette(list):
    """A list of colors that, as seaborn's, makes itself the color cycle in a with-block and restores the previous
    one after."""

    def __enter__(self):
        self._orig = plt.rcParams["axes.prop_cycle"]
        set_palette(self)
        return self

    def __exit__(self, *exc):
        plt.rcParams["axes.prop_cycle"] = self._orig
        return False

    def as_hex(self):
        return _Palette(["#%02x%02x%02x" % tuple(int(round(v * 255)) for v in c) for c in self])


def set_palette(palette, n_colors=None, desat=None, color_codes=False):
    """Make palette (anything color_palette takes) the color cycle of the plots that follow."""
    cols = color_palette(palette, n_colors, desat)
    plt.rcParams["axes.prop_cycle"] = _mpl.cycler("color", list(cols))


def reset_defaults():
    """matplotlib's own defaults again."""
    _mpl.rcdefaults()


def reset_orig():
    """The parameters as they were before seaborn changed them: matplotlib's defaults here."""
    _mpl.rcdefaults()


def despine(fig=None, ax=None, top=True, right=True, left=False, bottom=False, offset=None, trim=False):
    """Accepted; Sagebrush's Axes draw their frame whole, so nothing changes."""
    return None


# ---------------------------------------------------------------- data

def _layer(ax, **kw):
    # (what was drawn, for Sagebrush's tests: its Axes has no patches or lines lists to read back)
    layers = getattr(ax, "_sns_layers", None)
    if layers is None:
        layers = []
        try:
            ax._sns_layers = layers
        except AttributeError:
            return
    layers.append(kw)


def _labels(ax, xlabel=None, ylabel=None):
    # (the axis labels set, likewise recorded: Sagebrush's Axes has no get_xlabel)
    rec = getattr(ax, "_sns_labels", None) or ["", ""]
    if xlabel is not None:
        ax.set_xlabel(xlabel)
        rec[0] = xlabel
    if ylabel is not None:
        ax.set_ylabel(ylabel)
        rec[1] = ylabel
    try:
        ax._sns_labels = rec
    except AttributeError:
        pass


def _vector(data, x, name="x"):
    """The values to plot: data itself (a sequence or an array), or data's column x."""
    if x is None:
        v = data
    elif data is None:
        v = x
    elif isinstance(x, str):
        v = data[x]
    else:
        v = x
    a = np.asarray(v, dtype=float).ravel()
    return a[np.isfinite(a)]


def _label(data, x):
    if isinstance(x, str):
        return x
    return getattr(data if x is None else x, "name", None)


# ---------------------------------------------------------------- statistics

def _auto_edges(x, lo, hi):
    # (NumPy 2's histogram_bin_edges(x, "auto", range): over [lo, hi], widened by 0.5 each way when lo == hi, the
    # values in range give the width min(max(FD, sqrt/2), Sturges), where FD = 2 IQR n^(-1/3), sqrt = ptp/sqrt(n),
    # Sturges = ptp/(log2(n) + 1), ptp the values' own; a zero width, or no values, is one bin)
    if lo == hi:
        lo, hi = lo - 0.5, hi + 0.5
    x = x[(x >= lo) & (x <= hi)]
    n = x.size
    nbins = 1
    if n:
        ptp = float(x.max() - x.min())
        sturges = ptp / (np.log2(n) + 1.0)
        q75, q25 = np.percentile(x, [75, 25])
        fd = 2.0 * (q75 - q25) * n ** (-1.0 / 3.0)
        width = min(max(fd, ptp / np.sqrt(n) / 2.0), sturges)
        if width:
            nbins = int(np.ceil((hi - lo) / width))
    if nbins > 10 ** 7:
        # (NumPy would allocate the edges and fail with MemoryError, as seaborn does; refused before the work)
        raise MemoryError("histplot: the automatic bins would be %d bins" % nbins)
    return np.linspace(lo, hi, nbins + 1)


def _edges(x, bins, binwidth, binrange, discrete):
    """seaborn 0.13's histogram bins (its Hist statistic): discrete values' unit bins; a binwidth as the nearest
    number of bins over the range; NumPy's edges for a number of bins or "auto"; edges as given."""
    lo, hi = (float(x.min()), float(x.max())) if binrange is None else (float(binrange[0]), float(binrange[1]))
    if discrete:
        return np.arange(lo - 0.5, hi + 1.5)
    if binwidth is not None:
        bins = max(int(round((hi - lo) / binwidth)), 1)
    if isinstance(bins, str):
        if bins != "auto":
            raise _unsupported("histplot(bins=%r)" % bins)
        return _auto_edges(x, lo, hi)
    if np.ndim(bins) == 0:
        if lo == hi:
            lo, hi = lo - 0.5, hi + 0.5
        return np.linspace(lo, hi, int(bins) + 1)
    return np.asarray(bins, dtype=float)


def _hist(x, edges, stat):
    counts = np.histogram(x, bins=edges)[0].astype(float)
    widths = np.diff(edges)
    # (seaborn normalizes by the values the bins count: those outside a binrange or explicit bins are left out; none
    # counted, NaN)
    n = counts.sum()
    if stat == "count":
        h = counts
    elif stat == "frequency":
        h = counts / widths
    elif stat in ("probability", "proportion"):
        h = counts / n if n else np.full(counts.size, np.nan)
    elif stat == "percent":
        h = counts / n * 100 if n else np.full(counts.size, np.nan)
    elif stat == "density":
        h = counts / n / widths if n else np.full(counts.size, np.nan)
    else:
        raise ValueError("stat must be one of count, frequency, probability, proportion, percent, density")
    return h, widths


def _singular(x):
    # (seaborn skips the density of fewer than two values or of values with no variance)
    return x.size < 2 or _math.isclose(float(np.var(x)), 0.0)


_SINGULAR = "Dataset has 0 variance; skipping density estimate. Pass `warn_singular=False` to disable this warning."


def _kde(x, gridsize=200, cut=3, bw_adjust=1.0, clip=None):
    """seaborn's KDE: scipy.stats.gaussian_kde with Scott's factor n ** (-1/5) times bw_adjust, on gridsize points
    reaching cut bandwidths past the data: (support, density)."""
    n = x.size
    factor = n ** (-1.0 / 5.0) * bw_adjust
    bw = float(np.std(x, ddof=1)) * factor
    lo, hi = float(x.min()) - bw * cut, float(x.max()) + bw * cut
    if clip is not None:
        lo, hi = max(lo, clip[0] if clip[0] is not None else -np.inf), min(hi, clip[1] if clip[1] is not None else np.inf)
    support = np.linspace(lo, hi, gridsize)
    if bw == 0:
        return support, np.zeros(gridsize)
    z = (support[:, None] - x[None, :]) / bw
    density = np.exp(-0.5 * z * z).sum(axis=1) / (n * bw * _math.sqrt(2 * _math.pi))
    return support, density


# ---------------------------------------------------------------- distributions

def histplot(data=None, *, x=None, y=None, hue=None, weights=None, stat="count", bins="auto", binwidth=None,
             binrange=None, discrete=None, cumulative=False, common_bins=True, common_norm=True, multiple="layer",
             element="bars", fill=True, shrink=1, kde=False, kde_kws=None, line_kws=None, thresh=0, pthresh=None,
             pmax=None, cbar=False, cbar_ax=None, cbar_kws=None, palette=None, hue_order=None, hue_norm=None,
             color=None, log_scale=None, legend=True, ax=None, **kwargs):
    for name, value in (("y", y), ("hue", hue), ("weights", weights), ("log_scale", log_scale)):
        if value is not None:
            raise _unsupported("histplot(%s=...)" % name)
    if cumulative or element != "bars" or not fill or multiple != "layer":
        raise _unsupported("histplot's cumulative, element, fill and multiple options")
    v = _vector(data, x)
    if ax is None:
        ax = plt.gca()
    color = _DEEP[0] if color is None else color
    edges = _edges(v, bins, binwidth, binrange, bool(discrete))
    h, widths = _hist(v, edges, stat)
    left = edges[:-1] + (1 - shrink) / 2 * widths
    bar_kw = {"alpha": kwargs.pop("alpha", 0.75), "edgecolor": kwargs.pop("edgecolor", kwargs.pop("ec", "white"))}
    lw = kwargs.pop("linewidth", kwargs.pop("lw", None))
    if lw is not None:
        bar_kw["linewidth"] = lw
    bar_kw.update(kwargs)
    w = widths * shrink
    if w.size and np.allclose(w, w[0], rtol=1e-9, atol=0):  # (linspace's widths, equal but for rounding)
        ax.bar(left.tolist(), h.tolist(), width=float(w[0]), align="edge", color=color, **bar_kw)
    else:
        # (uneven bins: a bar at a time, Sagebrush's bar taking one width)
        for xi, hi, wi in zip(left.tolist(), h.tolist(), w.tolist()):
            ax.bar([xi], [hi], width=wi, align="edge", color=color, **bar_kw)
    _layer(ax, kind="bars", x=left.tolist(), w=(widths * shrink).tolist(), h=h.tolist())
    if kde and not _singular(v):  # (a singular density: no line, and no warning, in histplot)
        kw = dict(kde_kws or {})
        kw.setdefault("cut", 0)
        s, d = _kde(v, gridsize=kw.get("gridsize", 200), cut=kw["cut"], bw_adjust=kw.get("bw_adjust", 1.0),
                    clip=kw.get("clip"))
        d = d * float(np.nansum(h * widths))
        ax.plot(s, d, **{"color": color, **dict(line_kws or {})})
        _layer(ax, kind="line", x=s.tolist(), y=d.tolist())
    _labels(ax, _label(data, x), {"count": "Count", "frequency": "Frequency", "probability": "Probability",
                                  "proportion": "Proportion", "percent": "Percent", "density": "Density"}[stat])
    return ax


def kdeplot(data=None, *, x=None, y=None, hue=None, weights=None, palette=None, hue_order=None, hue_norm=None,
            color=None, fill=None, multiple="layer", common_norm=True, common_grid=False, cumulative=False,
            bw_method="scott", bw_adjust=1, warn_singular=True, log_scale=None, levels=10, thresh=0.05,
            gridsize=200, cut=3, clip=None, legend=True, cbar=False, cbar_ax=None, cbar_kws=None, ax=None, **kwargs):
    for name, value in (("y", y), ("hue", hue), ("weights", weights), ("log_scale", log_scale)):
        if value is not None:
            raise _unsupported("kdeplot(%s=...)" % name)
    if cumulative or bw_method != "scott":
        raise _unsupported("kdeplot's cumulative and bw_method options")
    v = _vector(data, x)
    if ax is None:
        ax = plt.gca()
    color = _DEEP[0] if color is None else color
    _labels(ax, _label(data, x), "Density")
    if _singular(v):
        if warn_singular:
            import warnings
            warnings.warn(_SINGULAR, UserWarning, stacklevel=2)
        return ax
    s, d = _kde(v, gridsize=gridsize, cut=cut, bw_adjust=bw_adjust, clip=clip)
    if fill:
        # (a filled density is one shape, its alpha 0.25 unless given)
        a = kwargs.pop("alpha", 0.25)
        ax.fill_between(s.tolist(), [0.0] * s.size, d.tolist(), color=color, alpha=a, **kwargs)
        _layer(ax, kind="fill", x=s.tolist(), y=d.tolist(), alpha=a)
    else:
        ax.plot(s, d, color=color, **kwargs)
        _layer(ax, kind="line", x=s.tolist(), y=d.tolist())
    return ax


class FacetGrid:
    """seaborn's grid of Axes, one per facet: a row per level of `row`, a column per level of `col` (wrapped after
    col_wrap columns), each height inches high and height * aspect wide, sharing their axes (sharex, sharey); the
    facets' titles ("col = level", "row = level | col = level"), the axis labels on the outer Axes, and a legend
    outside the grid on the right (add_legend), the figure widened for it.  What relplot and displot return.
    seaborn's own hue of a FacetGrid, hue_kws, margin_titles, subplot_kws and gridspec_kws are not in Sagebrush;
    the Axes keep their frame whole (despine draws nothing)."""

    def __init__(self, data, *, row=None, col=None, hue=None, col_wrap=None, sharex=True, sharey=True, height=3,
                 aspect=1, palette=None, row_order=None, col_order=None, hue_order=None, hue_kws=None, dropna=False,
                 legend_out=True, despine=True, margin_titles=False, xlim=None, ylim=None, subplot_kws=None,
                 gridspec_kws=None):
        for name, value in (("hue", hue), ("hue_kws", hue_kws), ("subplot_kws", subplot_kws),
                            ("gridspec_kws", gridspec_kws)):
            if value is not None:
                raise _unsupported("FacetGrid(%s=...)" % name)
        if margin_titles:
            raise _unsupported("FacetGrid(margin_titles=True)")
        if row is not None and col_wrap is not None:
            raise ValueError("Cannot use `row` and `col_wrap` together.")
        self.data = data
        self._row_var, self._col_var, self._col_wrap, self._legend_out = row, col, col_wrap, legend_out
        self.row_names = self._names(row, row_order)
        self.col_names = self._names(col, col_order)
        self.hue_names = None
        self._hue_var = None
        self._legend_data = {}
        self._legend = None
        self._tight_layout_rect = [0, 0, 1, 1]
        nrow, ncol = max(1, len(self.row_names)), max(1, len(self.col_names))
        n = nrow * ncol
        if col_wrap is not None:
            n = ncol
            ncol, nrow = col_wrap, -(-ncol // col_wrap)
        self._nrow, self._ncol, self._n = nrow, ncol, n
        figsize = (ncol * height * aspect, nrow * height)
        if col_wrap is None:
            fig, axes = plt.subplots(nrow, ncol, figsize=figsize, sharex=sharex, sharey=sharey, squeeze=False)
        else:
            # (only the facets' Axes, in rows of col_wrap, as seaborn's; the shared ones' inner tick labels hidden)
            fig = plt.figure(figsize=figsize)
            flat = []
            for i in range(n):
                first = flat[0] if flat else None
                flat.append(fig.add_subplot(nrow, ncol, i + 1, sharex=first if sharex and first else None,
                                            sharey=first if sharey and first else None))
            for i, ax in enumerate(flat):
                if sharex and i + col_wrap < n:
                    ax.tick_params(labelbottom=False)
                if sharey and i % col_wrap:
                    ax.tick_params(labelleft=False)
            axes = np.empty(n, dtype=object)
            for i, ax in enumerate(flat):
                axes[i] = ax
        self._figure = fig
        self._axes = axes
        for ax in self._axes.flat:
            if xlim is not None:
                ax.set_xlim(xlim)
            if ylim is not None:
                ax.set_ylim(ylim)
        self.set_titles()
        self.tight_layout()

    def _names(self, var, order):
        if var is None:
            return []
        values = _column(self.data, var).tolist()
        return _level_order(values, order if order is not None else _known_order(self.data, var))

    @classmethod
    def _one(cls, fig, ax):
        """a grid of one Axes already made (displot's)"""
        g = cls.__new__(cls)
        g.data, g._row_var, g._col_var, g._col_wrap, g._legend_out = None, None, None, None, True
        g.row_names, g.col_names, g.hue_names, g._hue_var = [], [], None, None
        g._legend_data, g._legend, g._tight_layout_rect = {}, None, [0, 0, 1, 1]
        g._nrow = g._ncol = g._n = 1
        g._figure = fig
        g._axes = np.empty((1, 1), dtype=object)
        g._axes[0, 0] = ax
        return g

    @property
    def figure(self):
        return self._figure

    fig = figure

    @property
    def axes(self):
        """The Axes: an array of rows and columns, a flat one with col_wrap."""
        return self._axes

    @property
    def ax(self):
        """The one Axes, when there are no facets."""
        if self._axes.shape == (1, 1):
            return self._axes[0, 0]
        raise AttributeError("Use the `.axes` attribute when facet variables are assigned.")

    @property
    def axes_dict(self):
        """Each facet's Axes by its level (a (row, col) pair of them with both)."""
        if self._row_var is not None and self._col_var is not None:
            return {(r, c): self._axes[i, j] for i, r in enumerate(self.row_names) for j, c in enumerate(self.col_names)}
        names = self.row_names if self._row_var is not None else self.col_names
        return dict(zip(names, self._axes.flat))

    @property
    def legend(self):
        """The legend add_legend drew, or None."""
        return self._legend

    def _facets(self):
        """[(Axes, row level or None, col level or None, the rows' positions in the data)], facet by facet"""
        rows = list(range(len(self.data))) if self.data is not None else []
        rv = _column(self.data, self._row_var).tolist() if self._row_var is not None else None
        cv = _column(self.data, self._col_var).tolist() if self._col_var is not None else None
        out = []
        for i, r in enumerate(self.row_names or [None]):
            for j, c in enumerate(self.col_names or [None]):
                k = j if self._col_wrap is not None else None
                ax = self._axes.flat[k] if k is not None else self._axes[i, j]
                keep = [n for n in rows if (rv is None or rv[n] == r) and (cv is None or cv[n] == c)]
                out.append((ax, r, c, keep))
        return out

    def facet_data(self):
        """((row index, column index, 0), the facet's rows) for each facet, as seaborn's"""
        for n, (ax, r, c, keep) in enumerate(self._facets()):
            i = self.row_names.index(r) if r is not None else 0
            j = self.col_names.index(c) if c is not None else 0
            yield (i, j, 0), self.data.iloc[keep]

    def map_dataframe(self, func, *args, **kwargs):
        """func(*args, data=the facet's rows, **kwargs) on each facet's Axes (the current one while it draws)"""
        for ax, r, c, keep in self._facets():
            plt.sca(ax)
            func(*args, data=self.data.iloc[keep], **kwargs)
        # (the axis labels: the positional variables, else x= and y=, as seaborn's)
        labels = [kwargs.get("x"), kwargs.get("y")]
        for i, v in enumerate(args[:2]):
            labels[i] = v
        self.set_axis_labels(*labels)
        self.tight_layout()
        return self

    def map(self, func, *args, **kwargs):
        """func(the facet's column of each name in args..., **kwargs) on each facet's Axes"""
        for ax, r, c, keep in self._facets():
            plt.sca(ax)
            sub = self.data.iloc[keep]
            func(*[sub[a] for a in args], **kwargs)
        self.set_axis_labels(*args[:2])
        self.tight_layout()
        return self

    def _bottom(self):
        if self._col_wrap is None:
            return list(self._axes[-1, :])
        n, w = self._n, self._col_wrap
        return [ax for i, ax in enumerate(self._axes.flat) if i + w >= n]

    def _left(self):
        if self._col_wrap is None:
            return list(self._axes[:, 0])
        return [ax for i, ax in enumerate(self._axes.flat) if i % self._col_wrap == 0]

    def set_axis_labels(self, x_var=None, y_var=None, **kwargs):
        """The x label on the bottom row's Axes, the y label on the left column's; the others' cleared (unless
        clear_inner=False)"""
        clear_inner = kwargs.pop("clear_inner", True)
        if x_var is not None:
            self.set_xlabels(x_var, clear_inner=clear_inner, **kwargs)
        if y_var is not None:
            self.set_ylabels(y_var, clear_inner=clear_inner, **kwargs)
        return self

    def set_xlabels(self, label=None, clear_inner=True, **kwargs):
        bottom = self._bottom()
        for ax in self._axes.flat:
            if any(ax is b for b in bottom):
                ax.set_xlabel(label if label is not None else "", **kwargs)
            elif clear_inner:
                ax.set_xlabel("")
        return self

    def set_ylabels(self, label=None, clear_inner=True, **kwargs):
        left = self._left()
        for ax in self._axes.flat:
            if any(ax is b for b in left):
                ax.set_ylabel(label if label is not None else "", **kwargs)
            elif clear_inner:
                ax.set_ylabel("")
        return self

    def set_titles(self, template=None, **kwargs):
        """Each facet's title: "{row_var} = {row_name} | {col_var} = {col_name}", or the parts it has (row_template=
        and col_template= for each part)"""
        row_template = kwargs.pop("row_template", None) or "{row_var} = {row_name}"
        col_template = kwargs.pop("col_template", None) or "{col_var} = {col_name}"
        if template is None:
            if self._row_var is None:
                template = col_template
            elif self._col_var is None:
                template = row_template
            else:
                template = " | ".join([row_template, col_template])
        for ax, r, c, keep in self._facets():
            if self._row_var is None and self._col_var is None:
                continue
            ax.set_title(template.format(row_var=self._row_var, row_name=r, col_var=self._col_var, col_name=c),
                         **kwargs)
        return self

    def set(self, **kwargs):
        for ax in self._axes.flat:
            ax.set(**kwargs)
        return self

    def add_legend(self, legend_data=None, title=None, label_order=None, adjust_subtitles=False, **kwargs):
        """A legend of legend_data's handles ({label: handle}) in label_order: outside the grid on the right, the
        figure widened by the legend's width (legend_out), else in the first Axes"""
        if legend_data is None:
            legend_data = self._legend_data
        if label_order is None:
            label_order = list(legend_data.keys()) if self.hue_names is None else list(self.hue_names)
        handles = [legend_data[k] for k in label_order if k in legend_data]
        labels = [k[1] if isinstance(k, tuple) else k for k in label_order if k in legend_data]
        title = self._hue_var if title is None else title
        if self._legend_out:
            kwargs.setdefault("loc", "center right")
            kwargs.setdefault("frameon", False)
            kwargs.pop("scatterpoints", None)
            self._legend = self._figure.legend(handles, labels, **dict(kwargs, **({"title": title} if title else {})))
            # (its width as the legend draws it (_graphics' legend box): text at 6.6 units a character, the
            # marker's room, at 100 units to the inch), added to the figure's
            k = float(plt.rcParams.get("legend.fontsize", 10) if not isinstance(plt.rcParams.get("legend.fontsize"),
                                                                               str) else 10) / 10
            width = max([(len(str(t)) * 6.6 + 40) * k for t in labels] + ([len(str(title)) * 6.6 + 16] if title else [])) / 100
            w, h = self._figure.get_size_inches()
            self._figure.set_size_inches(w + width, h)
            right = 1 - (0.01 + width / (w + width))
            self._tight_layout_rect[2] = right
            self.tight_layout()
        else:
            kwargs.setdefault("loc", "best")
            self._legend = self._axes.flat[0].legend(handles, labels, **dict(kwargs, **({"title": title} if title else {})))
        return self

    def tight_layout(self, *args, **kwargs):
        kwargs = dict(kwargs)
        kwargs.setdefault("rect", list(self._tight_layout_rect))
        self._figure.tight_layout(*args, **kwargs)
        return self

    def despine(self, **kwargs):
        despine(self._figure, **kwargs)
        return self

    def savefig(self, *args, **kwargs):
        kwargs = dict(kwargs)
        kwargs.setdefault("bbox_inches", "tight")
        self._figure.savefig(*args, **kwargs)


def displot(data=None, *, x=None, y=None, hue=None, row=None, col=None, weights=None, kind="hist", rug=False,
            rug_kws=None, log_scale=None, legend=True, palette=None, hue_order=None, hue_norm=None, color=None,
            col_wrap=None, row_order=None, col_order=None, height=5, aspect=1, facet_kws=None, **kwargs):
    for name, value in (("row", row), ("col", col), ("hue", hue), ("facet_kws", facet_kws), ("rug_kws", rug_kws)):
        if value is not None:
            raise _unsupported("displot(%s=...)" % name)
    if rug:
        raise _unsupported("displot(rug=True)")
    fig = plt.figure(figsize=(height * aspect, height))
    ax = fig.add_subplot(1, 1, 1)
    if kind == "hist":
        histplot(data, x=x, y=y, weights=weights, color=color, log_scale=log_scale, ax=ax, **kwargs)
    elif kind == "kde":
        kdeplot(data, x=x, y=y, weights=weights, color=color, log_scale=log_scale, ax=ax, **kwargs)
    else:
        raise _unsupported("displot(kind=%r)" % kind)
    return FacetGrid._one(fig, ax)


# ---------------------------------------------------------------- categorical

def _null(c):
    # (a missing category: None or NaN, which seaborn leaves out)
    return c is None or (isinstance(c, float) and c != c)


def _category_order(cats, order):
    # (seaborn's categorical_order: as given; else numbers sorted, other values in order of first appearance)
    if order is not None:
        return list(order)
    seen = [c for c in dict.fromkeys(cats) if not _null(c)]
    if seen and all(isinstance(c, (int, float, np.integer, np.floating)) and not isinstance(c, bool) for c in seen):
        return sorted(seen)
    return seen


def _cat_label(c):
    return str(c)


def _groups(data, x, y, orient, order=None):
    """The categorical plots' groups: (labels, list of value arrays, value axis "y" or "x", wide, axis names). A list
    or an array is one unlabelled group; a DataFrame or a dict without x and y, one group per column (seaborn's wide
    form, each violin scaled on its own); x and y, one group per category of the categorical one, in seaborn's order,
    missing categories left out."""
    vert = orient not in ("h", "x", "horizontal")
    if x is None and y is None:
        if data is None:
            raise TypeError("No data was given")
        cols = None
        if (isinstance(data, np.ndarray) and data.ndim == 0) or \
                (isinstance(data, (list, tuple)) and any(isinstance(e, np.ndarray) and e.ndim == 0 for e in data)):
            # (seaborn takes len() of the data, or of each element: a 0-d array has none)
            raise TypeError("len() of unsized object")
        if isinstance(data, (list, tuple)) and data and all(isinstance(e, (list, tuple, range, np.ndarray)) or
                                                          hasattr(e, "__array__") for e in data):
            # (a list of vectors: one group per vector, seaborn's wide form, ragged lengths too, as a dict of them
            # keyed 0, 1, ...; each must be 1-D, as seaborn's; a 2-D array alone is one group per column, below)
            for e in data:
                sh = np.shape(e)
                if len(sh) != 1:
                    raise ValueError("Data must be 1-dimensional, got ndarray of shape %s instead" % (sh,))
            data = {i: e for i, e in enumerate(data)}
        if isinstance(data, dict):
            cols = list(data.keys())
        elif hasattr(data, "columns") and hasattr(data, "__getitem__"):
            cols = list(data.columns)
        if cols is not None:
            # (columns named alike as strings are one category, as seaborn's: {1: ..., "1": ...} draws both under
            # one tick; only the columns order= keeps are read, so a text column left out is never converted)
            wanted = None if order is None else {str(c) for c in order}
            vals = {}
            for c in cols:
                if wanted is not None and str(c) not in wanted:
                    continue
                e = data[c]
                if isinstance(e, np.ndarray) and e.ndim == 0:
                    # (a 0-d array entry: seaborn's wide form draws no group for it)
                    continue
                if np.ndim(e) == 0:
                    # (a plain number: a constant column, broadcast to the longest entry, as a DataFrame makes it)
                    # (over the columns read, as order= keeps them: an entry left out is never touched)
                    longest = max((len(data[k]) for k in cols if (wanted is None or str(k) in wanted)
                                   and not (isinstance(data[k], np.ndarray) and data[k].ndim == 0)
                                   and np.ndim(data[k]) == 1), default=1)
                    e = [e] * longest
                elif np.ndim(e) > 1:
                    raise ValueError("Data must be 1-dimensional, got ndarray of shape %s instead" % (np.shape(e),))
                v = np.asarray(e, dtype=float).ravel()
                vals.setdefault(str(c), []).append(v[np.isfinite(v)])
            names = list(vals)
        else:
            a = np.asarray(data, dtype=float)
            if a.ndim != 2:
                a = a.ravel()
                return [None], [a[np.isfinite(a)]], ("y" if vert else "x"), False, (None, None)
            vals = {str(i): [c[np.isfinite(c)]] for i, c in enumerate(a.T)}
            names = list(vals)
        keep = [str(c) for c in order] if order is not None else names
        groups = [np.concatenate(vals[nm]) if nm in vals else np.zeros(0) for nm in keep]
        return keep, groups, ("y" if vert else "x"), True, (None, None)
    if x is not None and y is not None:
        xs, ys = (data[x], data[y]) if isinstance(x, str) else (x, y)
        xa, ya = list(xs), list(ys)
        if len(xa) != len(ya):
            raise ValueError("All arrays must be of the same length")
        names = (_label(data, x), _label(data, y))
        # (the categories are x's values, vertically; y's, horizontally)
        cats_v, vals_v, axis = (xa, ya, "y") if vert else (ya, xa, "x")
        src = xs if cats_v is xa else ys
        # (an ordered or unordered pandas category: its levels, unobserved ones too, as seaborn's order)
        # (a Series of categories has them at .cat.categories, a Categorical at .categories)
        levels = getattr(getattr(src, "cat", None), "categories", None)
        if levels is None and type(src).__name__ == "Categorical":
            levels = getattr(src, "categories", None)
        cats = list(order) if order is not None else (list(levels) if levels is not None else _category_order(cats_v, None))
        groups = []
        for c in cats:
            v = np.asarray([vv for cc, vv in zip(cats_v, vals_v) if not _null(cc) and cc == c], dtype=float)
            groups.append(v[np.isfinite(v)])
        return [_cat_label(c) for c in cats], groups, axis, False, names
    key = x if x is not None else y
    v = data[key] if data is not None and isinstance(key, str) else key
    a = np.asarray(v, dtype=float).ravel()
    name = _label(data, key)
    names = (name, None) if x is not None else (None, name)
    return [None], [a[np.isfinite(a)]], ("x" if x is not None else "y"), False, names


def _box_stats(v, whis=1.5):
    """matplotlib's boxplot_stats, as seaborn's boxplot draws them: quartiles by linear interpolation, whiskers at the
    farthest data within whis IQRs of the box, the rest fliers."""
    q1, med, q3 = np.percentile(v, [25, 50, 75])
    iqr = q3 - q1
    lo_lim, hi_lim = q1 - whis * iqr, q3 + whis * iqr
    inside = v[(v >= lo_lim) & (v <= hi_lim)]
    wlo = float(inside.min()) if inside.size else float(q1)
    whi = float(inside.max()) if inside.size else float(q3)
    wlo, whi = min(wlo, q1), max(whi, q3)
    fliers = v[(v < wlo) | (v > whi)]
    return {"q1": float(q1), "med": float(med), "q3": float(q3), "whislo": wlo, "whishi": whi,
            "fliers": np.sort(fliers).tolist()}


def _cat_axes(ax, labels, axis, names=(None, None)):
    _labels(ax, names[0], names[1])
    n = len(labels)
    lim = (-0.5, n - 0.5)
    if axis == "y":
        ax.set_xlim(*lim)
        if labels != [None]:
            ax.set_xticks(list(range(n)))
            ax.set_xticklabels(labels)
        else:
            ax.set_xticks([])
    else:
        # (categories down the y axis run from the top, as seaborn's _adjust_cat_axis: the axis inverted)
        ax.set_ylim(lim[1], lim[0])
        if labels != [None]:
            ax.set_yticks(list(range(n)))
            ax.set_yticklabels(labels)
        else:
            ax.set_yticks([])


def _seg(ax, axis, pos, lo, hi, **kw):
    # (a segment along the value axis at a category position)
    if axis == "y":
        ax.plot([pos, pos], [lo, hi], **kw)
    else:
        ax.plot([lo, hi], [pos, pos], **kw)


def _cross(ax, axis, a, b, val, **kw):
    # (a segment across the category axis, from a to b, at a value)
    if axis == "y":
        ax.plot([a, b], [val, val], **kw)
    else:
        ax.plot([val, val], [a, b], **kw)


def boxplot(data=None, *, x=None, y=None, hue=None, order=None, hue_order=None, orient=None, color=None,
            palette=None, saturation=0.75, fill=True, dodge="auto", width=0.8, gap=0, whis=1.5, linecolor="auto",
            linewidth=None, fliersize=None, hue_norm=None, native_scale=False, log_scale=None, formatter=None,
            legend="auto", ax=None, **kwargs):
    if hue is not None or log_scale is not None or native_scale:
        raise _unsupported("boxplot's hue, log_scale and native_scale")
    showfliers = kwargs.pop("showfliers", True)
    if kwargs:
        raise _unsupported("boxplot(%s=...)" % sorted(kwargs)[0])
    labels, groups, axis, wide, names = _groups(data, x, y, orient, order)
    if ax is None:
        ax = plt.gca()
    face = _DEEP[0] if color is None else color
    edge = "#3f3f3f" if linecolor == "auto" else linecolor
    lw = 1.25 if linewidth is None else linewidth
    from matplotlib.path import Path
    from matplotlib.patches import PathPatch
    import warnings
    from matplotlib import MatplotlibDeprecationWarning
    # (seaborn 0.13.2 draws its boxes with matplotlib's bxp(vert=...), which Matplotlib 3.11 warns of)
    warnings.warn("vert: bool was deprecated in Matplotlib 3.11 and will be removed in 3.13. Use orientation: "
                  "{'vertical', 'horizontal'} instead.", MatplotlibDeprecationWarning, stacklevel=2)
    for i, v in enumerate(groups):
        if v.size == 0:
            continue
        st = _box_stats(v, whis)
        a, b = i - width / 2, i + width / 2
        cw = width / 4

        def xy(pos, val):
            # (a point along the categories at pos, the values at val, on the plot's axes)
            return (pos, val) if axis == "y" else (val, pos)

        def seg(p0, v0, p1, v1):
            (x0, y0), (x1, y1) = xy(p0, v0), xy(p1, v1)
            ax.plot([x0, x1], [y0, y1], color=edge, linewidth=lw, label="_nolegend_")
        # (as matplotlib's bxp, which seaborn's boxplot draws with: the box, a patch closed on its first corner, then
        # the two whiskers from the box out, the two caps, the median, and the fliers (a line of markers, empty
        # when there are none), each its own artist, none in a legend)
        corners = [xy(a, st["q1"]), xy(b, st["q1"]), xy(b, st["q3"]), xy(a, st["q3"]), xy(a, st["q1"])]
        box = Path(corners + [corners[0]], [Path.MOVETO] + [Path.LINETO] * 4 + [Path.CLOSEPOLY])
        ax.add_patch(PathPatch(box, facecolor=face if fill else "none", edgecolor=edge, linewidth=lw,
                               label="_nolegend_"))
        seg(i, st["q1"], i, st["whislo"])
        seg(i, st["q3"], i, st["whishi"])
        seg(i - cw, st["whislo"], i + cw, st["whislo"])
        seg(i - cw, st["whishi"], i + cw, st["whishi"])
        seg(a, st["med"], b, st["med"])
        if showfliers:
            fl = list(st["fliers"])
            xs, ys = ([i] * len(fl), fl) if axis == "y" else (fl, [i] * len(fl))
            ax.plot(xs, ys, linestyle="none", marker="d", markersize=fliersize or 5, color=edge, label="_nolegend_")
        _layer(ax, kind="box", pos=i, **dict(st, fliers=st["fliers"] if showfliers else []))
    _cat_axes(ax, labels, axis, names)
    return ax


def violinplot(data=None, *, x=None, y=None, hue=None, order=None, hue_order=None, orient=None, color=None,
               palette=None, saturation=0.75, fill=True, inner="box", split=False, width=0.8, dodge="auto", gap=0,
               linewidth=None, linecolor="auto", cut=2, gridsize=100, bw_method="scott", bw_adjust=1,
               density_norm="area", common_norm=False, hue_norm=None, formatter=None, log_scale=None,
               native_scale=False, legend="auto", inner_kws=None, ax=None, **kwargs):
    if hue is not None or split or bw_method != "scott" or log_scale is not None or native_scale:
        raise _unsupported("violinplot's hue, split, bw_method, log_scale and native_scale")
    if density_norm not in ("area", "width"):
        raise _unsupported("violinplot(density_norm=%r)" % density_norm)
    if kwargs or inner_kws:
        raise _unsupported("violinplot(%s=...)" % (sorted(kwargs)[0] if kwargs else "inner_kws"))
    labels, groups, axis, wide, names = _groups(data, x, y, orient, order)
    if ax is None:
        ax = plt.gca()
    main = _DEEP[0] if color is None else color
    edge = "#3f3f3f" if linecolor == "auto" else linecolor
    if not fill:
        # (an unfilled violin: its outline in the main color)
        edge = main if linecolor == "auto" else linecolor
    curves = [None if _singular(v) else _kde(v, gridsize=gridsize, cut=cut, bw_adjust=bw_adjust) for v in groups]
    # (density_norm "area": the widest density at half the width; wide-form data's columns are each scaled on their
    # own, long-form categories on one scale; "width": each its own)
    peak = max((c[1].max() for c in curves if c is not None), default=1.0)
    for i, (v, c) in enumerate(zip(groups, curves)):
        if v.size == 0:
            continue
        if c is None:
            # (no density: seaborn's violin is a line across the full width at the value)
            val = float(v[0])
            _cross(ax, axis, i - width / 2, i + width / 2, val, color=edge)
            _layer(ax, kind="violin", pos=i, support=[val], half=[width / 2], singular=True)
            continue
        s, d = c
        top = d.max() if (density_norm == "width" or wide) else peak
        half = d / top * (width / 2)
        if fill:
            _fill_violin(ax, axis, i, s, half, main)
        # (the outline, closed back to its first point)
        across = (i - half).tolist() + (i + half)[::-1].tolist()
        along = s.tolist() + s[::-1].tolist()
        across.append(across[0])
        along.append(along[0])
        if axis == "y":
            ax.plot(across, along, color=edge)
        else:
            ax.plot(along, across, color=edge)
        st = _box_stats(v)
        if inner is not None and inner.startswith("box"):
            _seg(ax, axis, i, st["whislo"], st["whishi"], color=edge, linewidth=1.5)
            _seg(ax, axis, i, st["q1"], st["q3"], color=edge, linewidth=4.5)
            pt = ([i], [st["med"]]) if axis == "y" else ([st["med"]], [i])
            ax.plot(*pt, linestyle="none", marker="o", markersize=3, color="white")
        elif inner is not None and inner.startswith("quart"):
            for q in (st["q1"], st["med"], st["q3"]):
                w = float(np.interp(q, s, half))
                _cross(ax, axis, i - w, i + w, q, color=edge, linestyle="--" if q != st["med"] else "-")
        elif inner is not None and inner.startswith("stick"):
            for val in v:
                w = float(np.interp(val, s, half))
                _cross(ax, axis, i - w, i + w, val, color=edge, linewidth=0.5)
        elif inner is not None and inner.startswith("point"):
            pts = ([float(i)] * v.size, v.tolist()) if axis == "y" else (v.tolist(), [float(i)] * v.size)
            ax.scatter(pts[0], pts[1], s=4, color=edge)
        elif inner is not None:
            raise ValueError("inner must be one of box, quart, stick, point or None")
        _layer(ax, kind="violin", pos=i, support=s.tolist(), half=half.tolist(), inner=inner, fill=bool(fill), **st)
    _cat_axes(ax, labels, axis, names)
    return ax


def _fill_violin(ax, axis, i, s, half, face):
    # (the violin's body: the band between the two mirrored density curves)
    if axis == "y":
        ax.fill_betweenx(s.tolist(), (i - half).tolist(), (i + half).tolist(), color=face) \
            if hasattr(ax, "fill_betweenx") else _fill_vertical(ax, i, s, half, face)
    else:
        ax.fill_between(s.tolist(), (i - half).tolist(), (i + half).tolist(), color=face)


def _fill_vertical(ax, i, s, half, face):
    # (no fill_betweenx: thin horizontal bands, one per grid step)
    for k in range(len(s) - 1):
        w = float(max(half[k], half[k + 1]))
        ax.fill_between([i - w, i + w], [float(s[k])] * 2, [float(s[k + 1])] * 2, color=face, linewidth=0)


def stripplot(data=None, *, x=None, y=None, hue=None, order=None, hue_order=None, jitter=True, dodge=False,
              orient=None, color=None, palette=None, size=5, edgecolor="face", linewidth=0, hue_norm=None,
              log_scale=None, native_scale=False, formatter=None, legend="auto", ax=None, **kwargs):
    if hue is not None or log_scale is not None or native_scale:
        raise _unsupported("stripplot's hue, log_scale and native_scale")
    labels, groups, axis, wide, names = _groups(data, x, y, orient, order)
    if ax is None:
        ax = plt.gca()
    face = _DEEP[0] if color is None else color
    # (marker edges: none at linewidth 0, seaborn's default; else the edge color, the face's for "face")
    if linewidth:
        kwargs.setdefault("edgecolors", face if edgecolor == "face" else edgecolor)
        kwargs.setdefault("linewidths", linewidth)
    # (seaborn's jitter: 0.1 of the categories' spacing, or the amount given, uniform on either side; a lone point
    # is not jittered)
    jlim = 0.1 if jitter is True else float(jitter or 0)
    for i, v in enumerate(groups):
        off = np.random.uniform(-jlim, jlim, v.size) if jlim and v.size > 1 else np.zeros(v.size)
        pos = i + off
        xs, ys = (pos, v) if axis == "y" else (v, pos)
        ax.scatter(xs.tolist(), ys.tolist(), s=size ** 2, color=face, **kwargs)
        _layer(ax, kind="points", pos=i, values=v.tolist(), offsets=off.tolist(),
               edge=kwargs.get("edgecolors"), linewidth=kwargs.get("linewidths", 0))
    _cat_axes(ax, labels, axis, names)
    return ax


def swarmplot(data=None, *, x=None, y=None, hue=None, order=None, hue_order=None, dodge=False, orient=None,
              color=None, palette=None, size=5, edgecolor=None, linewidth=0, hue_norm=None, log_scale=None,
              native_scale=False, formatter=None, legend="auto", warn_thresh=0.05, ax=None, **kwargs):
    """Points that don't overlap, as seaborn's swarm places them: each value, from the smallest, at the free position
    closest to its category's center. The point's size in data units comes from the default figure's (Sagebrush's
    Axes has no transforms), so the swarm's width can differ from seaborn's by a little."""
    if hue is not None or log_scale is not None or native_scale:
        raise _unsupported("swarmplot's hue, log_scale and native_scale")
    labels, groups, axis, wide, names = _groups(data, x, y, orient, order)
    if ax is None:
        ax = plt.gca()
    face = _DEEP[0] if color is None else color
    allv = np.concatenate([g for g in groups if g.size]) if any(g.size for g in groups) else np.zeros(1)
    span = float(allv.max() - allv.min()) or 1.0
    # (a point's diameter, in points, over the Axes' size in points: 6.4 x 4.8 inches, 77.5% x 77% of it)
    val_pts, cat_pts = (0.77 * 4.8 * 72, 0.775 * 6.4 * 72) if axis == "y" else (0.775 * 6.4 * 72, 0.77 * 4.8 * 72)
    d_val = size / val_pts * span * 1.1
    d_cat = size / cat_pts * len(groups)
    for i, v in enumerate(groups):
        off = _beeswarm(np.asarray(v), d_val, d_cat)
        pos = i + off
        xs, ys = (pos, v) if axis == "y" else (v, pos)
        ax.scatter(xs.tolist(), ys.tolist(), s=size ** 2, color=face, **kwargs)
        _layer(ax, kind="points", pos=i, values=v.tolist(), offsets=off.tolist())
    _cat_axes(ax, labels, axis, names)
    return ax


def _beeswarm(v, d_val, d_cat):
    # (seaborn's Beeswarm in data units scaled to circles: values in sorted order; each takes, among 0 and the
    # positions tangent to already-placed neighbours within one diameter, the one nearest the center that overlaps
    # none of them)
    order = np.argsort(v, kind="mergesort")
    placed = []
    offs = np.zeros(v.size)
    for idx in order:
        y = float(v[idx]) / d_val
        near = [(px, py) for px, py in placed if abs(py - y) < 1.0]
        cands = [0.0]
        for px, py in near:
            dx = _math.sqrt(max(1.0 - (py - y) ** 2, 0.0))
            cands += [px - dx, px + dx]
        cands.sort(key=lambda c: (abs(c), c))
        for c in cands:
            if all((c - px) ** 2 + (y - py) ** 2 >= 1.0 - 1e-9 for px, py in near):
                break
        placed.append((c, y))
        offs[idx] = c * d_cat
    return offs


# ---------------------------------------------------------------- relational and joint

def _unique_dashes(n):
    """seaborn's style dashes for n levels (utils.unique_dashes): solid, then four patterns, then combinations of
    long and short dashes"""
    import itertools
    out = ["", (4, 1.5), (1, 1), (3, 1.25, 1.5, 1.25), (5, 1, 1, 1)]
    p = 3
    while len(out) < n:
        a = itertools.combinations_with_replacement([3, 1.25], p)
        b = itertools.combinations_with_replacement([4, 1], p)
        for segments in itertools.chain(*zip(list(a)[1:-1][::-1], list(b)[1:-1])):
            gap = min(segments)
            out.append(tuple(itertools.chain(*((seg, gap) for seg in segments))))
        p += 1
    return out[:n]


def _line_style_mapping(values, markers=None, dashes=True, order=None):
    """(levels, {level: marker or None}, {level: dashes or None}) for a line plot's style variable, as seaborn's
    StyleMapping: markers and dashes each True (seaborn's cycles), a list, a dict, or none"""
    from matplotlib.pyplot import _unfilled
    levels = _level_order([v for v in values if not _missing_value(v)], order)

    def attrs(arg, defaults, name):
        if arg is True:
            return dict(zip(levels, defaults))
        if isinstance(arg, dict):
            missing = _builtins.set(levels) - _builtins.set(arg)
            if missing:
                raise ValueError("These `%s` levels are missing values: %s" % (name, missing))
            return dict(arg)
        if isinstance(arg, (list, tuple)):
            return dict(zip(levels, _list_length(levels, list(arg), name)))
        if arg:
            raise ValueError("This `%s` argument was not understood: %s" % (name, arg))
        return {}
    mk = attrs(markers, _unique_markers(len(levels)), "markers")
    ds = attrs(dashes, _unique_dashes(len(levels)), "dashes")
    filled = [not _unfilled(mk[v]) for v in levels if v in mk]
    if any(filled) and not all(filled):
        raise ValueError("Filled and line art markers cannot be mixed")
    return levels, mk, ds


def _dash_css(spec, lw):
    """a line's dashes as SVG draws them: matplotlib's pattern (points), scaled by the line width (lines.scale_dashes)
    and in SVG units; None for a solid line"""
    if spec in (None, "", ()) or isinstance(spec, str):
        return None
    k = lw if plt.rcParams.get("lines.scale_dashes", True) else 1.0
    return ",".join("%.12g" % (float(v) * k * 100 / 72) for v in spec)


def lineplot(data=None, *, x=None, y=None, hue=None, size=None, style=None, units=None, weights=None, palette=None,
             hue_order=None, hue_norm=None, sizes=None, size_order=None, size_norm=None, dashes=True, markers=None,
             style_order=None, estimator="mean", errorbar=("ci", 95), n_boot=1000, seed=None, orient="x", sort=True,
             err_style="band", err_kws=None, legend="auto", ci="deprecated", ax=None, **kwargs):
    """y against x as lines, as seaborn's lineplot: a line per level of hue (its color), size (its width) and style
    (its dashes and markers), each sorted along x; where an x has several values, their estimate (the mean by
    default) and its error band (a 95% bootstrap confidence interval, errorbar=) as a band (err_style="band") or
    bars; units= draws a line per unit (with estimator=None). A sequence's values against their index too.
    Returns the Axes."""
    import warnings
    if ci != "deprecated":
        errorbar = None if ci is None else "sd" if ci == "sd" else ("ci", ci)
        warnings.warn("\n\nThe `ci` parameter is deprecated. Use `errorbar=%r` for the same effect.\n" % (errorbar,),
                      FutureWarning, stacklevel=2)
    if weights is not None:
        raise _unsupported("lineplot(weights=...)")
    if x is None and y is None and hue is None and size is None and style is None and units is None:
        return _lineplot_flat(data, orient, sort, ax, kwargs)
    ax = _ax(ax)
    if orient not in ("x", "y"):
        raise ValueError("`orient` must be either 'x' or 'y', not %r." % (orient,))
    if err_style not in ("band", "bars", None):
        raise ValueError("`err_style` must be 'band' or 'bars', not %s" % (err_style,))
    if legend and isinstance(legend, str) and legend not in ("auto", "brief", "full"):
        raise ValueError("`legend` must be 'auto', 'brief', 'full', or a boolean.")
    (xs, ys, hs, ss, sts, us), (xn, yn, hn, sn, stn, un) = _variables(data, x=x, y=y, hue=hue, size=size, style=style,
                                                                     units=units)
    if xs is None or ys is None:
        raise _unsupported("lineplot with only one of x= and y=")
    _palette_without_hue(hs, palette)
    _same_length(xs, ys, hs, ss, sts, us)
    kw = dict(kwargs)
    color = kw.pop("color", kw.pop("c", None))
    lw_given = kw.pop("linewidth", kw.pop("lw", None))
    marker_given = kw.pop("marker", None)
    for k in ("markeredgewidth", "mew", "markeredgecolor", "mec"):
        kw.pop(k, None)
    label = kw.pop("label", None)
    hue_map = _hue_mapping(hs, palette, hue_order if hue_order is not None else _known_order(data, hue), hue_norm) \
        if hs is not None else None
    size_map = _size_mapping(ss, sizes, size_order if size_order is not None else _known_order(data, size),
                             size_norm, default=tuple(v * plt.rcParams["lines.linewidth"] for v in (0.5, 2))) \
        if ss is not None else None
    style_map = _line_style_mapping(sts, markers, dashes,
                                    style_order if style_order is not None else _known_order(data, style)) \
        if sts is not None else None
    # (rows missing any variable are not drawn, as seaborn drops them)
    rows = [i for i in range(len(xs)) if all(v is None or not _missing_value(v[i]) for v in (xs, ys, hs, ss, sts, us))]
    other = "y" if orient == "x" else "x"
    groups = []
    hl = hue_map[0] if hue_map else [None]
    sl = size_map[0] if size_map else [None]
    tl = style_map[0] if style_map else [None]
    hkey = (lambda v: float(v) if isinstance(v, float) else v)
    for h in hl:
        for z in sl:
            for t in tl:
                g = [i for i in rows if (hs is None or hkey(hs[i]) == h) and (ss is None or ss[i] == z)
                     and (sts is None or sts[i] == t)]
                if g:
                    groups.append((h, z, t, g))
    agg = estimator is not None
    # (no hue and no color given: the cycle's next color, taken once, for every line, as seaborn's default color)
    if hue_map is None and color is None:
        color = ax._color(None, True)
    for h, z, t, g in groups:
        pos = {"x": [float(xs[i]) for i in g], "y": [float(ys[i]) for i in g]}
        units_of = [us[i] for i in g] if us is not None else None
        order = list(range(len(g)))
        if sort:
            order.sort(key=lambda k: ((units_of[k],) if units_of is not None else ()) + (pos[orient][k], pos[other][k]))
        a = [pos[orient][k] for k in order]
        b = [pos[other][k] for k in order]
        u = [units_of[k] for k in order] if units_of is not None else None
        lo = hi = None
        if agg and len(_builtins.set(a)) < len(a):
            if units is not None:
                raise ValueError("estimator must be None when specifying units")
            keys = sorted(_builtins.set(a)) if sort else list(dict.fromkeys(a))
            est, lo, hi = [], [], []
            for key in keys:
                vals = [b[k] for k in range(len(a)) if a[k] == key]
                e = _estimate(vals, estimator)
                iv = _interval(vals, e, errorbar, estimator, n_boot, seed)
                est.append(e)
                lo.append(iv[0] if iv else _math.nan)
                hi.append(iv[1] if iv else _math.nan)
            a, b = keys, est
        line_color = None
        if hue_map is not None:
            line_color = hue_map[3](h) if hue_map[2] else hue_map[1][h]
        lw = size_map[3](z) if size_map is not None else (lw_given if lw_given is not None else
                                                           plt.rcParams["lines.linewidth"])
        mk = style_map[1].get(t) if style_map is not None else None
        mk = marker_given if mk is None else mk
        ds = style_map[2].get(t) if style_map is not None else None
        pieces = [(a, b)] if u is None else [([a[k] for k in range(len(a)) if u[k] == v],
                                              [b[k] for k in range(len(a)) if u[k] == v]) for v in sorted(_builtins.set(u), key=_sort_key)]
        for pa, pb in pieces:
            px, py = (pa, pb) if orient == "x" else (pb, pa)
            # (with a hue, each line takes the cycle's next color, as matplotlib's plot does with none given, then the
            # hue's replaces it)
            col = color if color is not None else ax._color(None, True)
            if line_color is not None:
                col = line_color
            opts = dict(kw, color=col, linewidth=lw)
            if mk is not None:
                opts["marker"] = mk
            if label is not None:
                opts["label"] = label
            line, = ax.plot(px, py, **opts)
            dash = _dash_css(ds, lw)
            if dash:
                line._prim.options["dash"] = dash
            _layer(ax, kind="line", x=list(px), y=list(py))
        if agg and errorbar is not None and lo is not None:
            if err_style == "band":
                if orient == "y":
                    raise _unsupported("lineplot(orient='y') with an error band")
                ekw = dict(err_kws or {})
                ekw.setdefault("alpha", .2)
                ax.fill_between(a, lo, hi, color=col, **ekw)
            elif err_style == "bars":
                ekw = dict(err_kws or {})
                err = ([bb - l for bb, l in zip(b, lo)], [hh - bb for bb, hh in zip(b, hi)])
                ax.errorbar(*((a, b) if orient == "x" else (b, a)), **{("yerr" if orient == "x" else "xerr"): err},
                            linestyle="", color=col, **ekw)
    _labels(ax, xn, yn)
    if legend and (hue_map is not None or size_map is not None or style_map is not None):
        hue_entries = _hue_legend_entries(hs, hue_map[0], hue_map[1], hue_map[2], hue_map[3], legend) \
            if hue_map is not None else None
        default = None if hue_map is not None else color
        handles, texts, title = _relational_entries(
            legend, (hn, hue_entries), (sn, ss, size_map), (stn, style_map), default, kw.get("alpha"),
            lw_given if lw_given is not None else plt.rcParams["lines.linewidth"], marker_given, None, 0, kind="line")
        if handles:
            # (the entries artists of the Axes and the legend of every labelled artist, as seaborn's)
            _on_axes(ax, handles, texts)
            ax.legend(loc=plt.rcParams["legend.loc"], **({"title": title} if title else {}))
    return ax


def _sort_key(v):
    return (0, v) if _is_number(v) else (1, str(v))


def _lineplot_flat(data, orient, sort, ax, kwargs):
    """lineplot(data) of a sequence or Series: its values against their index"""
    x = y = None
    if ax is None:
        ax = plt.gca()
    if x is None and y is None:
        ys = np.asarray(data, dtype=float).ravel()
        idx = getattr(data, "index", None)
        # (a Series' index; a list's index is a method)
        xs = np.asarray(list(idx), dtype=float) if idx is not None and not callable(idx) else np.arange(ys.size, dtype=float)
        xl = yl = None
    else:
        xs = np.asarray(data[x] if isinstance(x, str) else x, dtype=float).ravel()
        ys = np.asarray(data[y] if isinstance(y, str) else y, dtype=float).ravel()
        xl, yl = _label(data, x), _label(data, y)
    if xs.size != ys.size:
        raise ValueError("All arrays must be of the same length")
    # (rows missing either value are left out, as seaborn drops them)
    keep = np.isfinite(xs) & np.isfinite(ys)
    xs, ys = xs[keep], ys[keep]
    if orient not in ("x", "y"):
        raise ValueError("`orient` must be either 'x' or 'y', not %r." % (orient,))
    key = xs if orient == "x" else ys
    if len(_builtins.set(key.tolist())) != key.size:  # (the builtin: this module defines seaborn.set)
        raise _unsupported("lineplot with repeated %s values (its mean and confidence band)" % orient)
    if sort:
        # (sorted along orient's variable)
        o = np.argsort(key, kind="mergesort")
        xs, ys = xs[o], ys[o]
    # (no color given: the Axes' next one, so each line takes the next color of the cycle)
    ax.plot(xs.tolist(), ys.tolist(), **kwargs)
    _layer(ax, kind="line", x=xs.tolist(), y=ys.tolist())
    _labels(ax, xl, yl)
    return ax


class JointGrid:
    """What jointplot returns: the joint Axes, the two marginal Axes and the figure."""

    def __init__(self, fig, ax_joint, ax_marg_x, ax_marg_y):
        self.figure = self.fig = fig
        self.ax_joint, self.ax_marg_x, self.ax_marg_y = ax_joint, ax_marg_x, ax_marg_y

    def set_axis_labels(self, xlabel="", ylabel="", **kw):
        _labels(self.ax_joint, xlabel, ylabel)
        return self

    def savefig(self, *args, **kw):
        self.figure.savefig(*args, **kw)


def jointplot(data=None, *, x=None, y=None, hue=None, kind="scatter", height=6, ratio=5, space=0.2, dropna=False,
              xlim=None, ylim=None, color=None, palette=None, hue_order=None, hue_norm=None, marginal_ticks=False,
              joint_kws=None, marginal_kws=None, **kwargs):
    """A scatterplot of y against x with each one's histogram on its margin, the margins sharing the joint Axes'
    x and y axes."""
    if hue is not None or kind != "scatter":
        raise _unsupported("jointplot's hue and kinds other than scatter")
    mkw = dict(marginal_kws or {})
    hist_opts = {k: mkw.pop(k) for k in ("bins", "binwidth", "binrange", "discrete", "stat") if k in mkw}
    if mkw:
        raise _unsupported("jointplot(marginal_kws={%r: ...})" % sorted(mkw)[0])
    xs = np.asarray(data[x] if isinstance(x, str) else x, dtype=float).ravel()
    ys = np.asarray(data[y] if isinstance(y, str) else y, dtype=float).ravel()
    if xs.size != ys.size:
        raise ValueError("All arrays must be of the same length")
    # (the scatter takes the pairs with both values; each margin, every value of its own variable)
    both = np.isfinite(xs) & np.isfinite(ys)
    mx, my = xs[np.isfinite(xs)], ys[np.isfinite(ys)]
    if dropna:
        mx, my = xs[both], ys[both]
    color = _DEEP[0] if color is None else color
    fig = plt.figure(figsize=(height, height))
    total = ratio + 1
    gs = fig.add_gridspec(total, total, wspace=space, hspace=space)
    ax_joint = fig.add_subplot(gs[1:, :-1])
    ax_marg_x = fig.add_subplot(gs[0, :-1], sharex=ax_joint)
    ax_marg_y = fig.add_subplot(gs[1:, -1], sharey=ax_joint)
    ax_joint.scatter(xs[both].tolist(), ys[both].tolist(), **{"color": color, **dict(joint_kws or {}), **kwargs})
    _layer(ax_joint, kind="scatter", x=xs[both].tolist(), y=ys[both].tolist())
    stat = hist_opts.get("stat", "count")
    ex = _edges(mx, hist_opts.get("bins", "auto"), hist_opts.get("binwidth"), hist_opts.get("binrange"),
                bool(hist_opts.get("discrete"))) if mx.size else np.array([0.0, 1.0])
    hx, wx = _hist(mx, ex, stat)
    for e, h_, w_ in zip(ex[:-1].tolist(), hx.tolist(), wx.tolist()):
        ax_marg_x.bar([e], [h_], width=w_, align="edge", color=color, alpha=0.75, edgecolor="white")
    _layer(ax_marg_x, kind="bars", x=ex[:-1].tolist(), w=wx.tolist(), h=hx.tolist())
    ey = _edges(my, hist_opts.get("bins", "auto"), hist_opts.get("binwidth"), hist_opts.get("binrange"),
                bool(hist_opts.get("discrete"))) if my.size else np.array([0.0, 1.0])
    hy, wy = _hist(my, ey, stat)
    for e, h_, w_ in zip(ey[:-1].tolist(), hy.tolist(), wy.tolist()):
        if _barh_takes_align():
            ax_marg_y.barh([e], [h_], height=w_, align="edge", color=color, alpha=0.75, edgecolor="white")
        else:
            ax_marg_y.barh([e + w_ / 2], [h_], height=w_, color=color, alpha=0.75, edgecolor="white")
    _layer(ax_marg_y, kind="bars", x=ey[:-1].tolist(), w=wy.tolist(), h=hy.tolist())
    # (the margins' shared axes carry no tick labels, nor, without marginal_ticks, their count axes)
    ax_marg_x.tick_params(labelbottom=False, labelleft=bool(marginal_ticks))
    ax_marg_y.tick_params(labelleft=False, labelbottom=bool(marginal_ticks))
    if xlim is not None:
        ax_joint.set_xlim(*xlim)
    if ylim is not None:
        ax_joint.set_ylim(*ylim)
    _labels(ax_joint, _label(data, x), _label(data, y))
    return JointGrid(fig, ax_joint, ax_marg_x, ax_marg_y)


def _barh_takes_align():
    import inspect
    try:
        return "align" in inspect.signature(plt.Axes.barh).parameters
    except (TypeError, ValueError, AttributeError):
        return False


# ---------------------------------------------------------------- variables (barplot, scatterplot, heatmap)

def _is_frame(d):
    return hasattr(d, "columns") and hasattr(d, "iloc")


def _is_series(d):
    return hasattr(d, "iloc") and not hasattr(d, "columns")


def _floats(v):
    """A vector's values as floats, NaNs and Nones left out."""
    if _is_series(v):
        v = v.tolist()
    elif hasattr(v, "tolist"):
        v = np.asarray(v, dtype=float).ravel().tolist()
    out = []
    for x in v:
        if x is None:
            continue
        x = float(x)
        if x == x:
            out.append(x)
    return out


def _name(v):
    n = getattr(v, "name", None) if _is_series(v) else None
    return None if n is None else str(n)


def _column(data, key):
    """data[key] for a DataFrame or a dict, or key itself when it is a vector."""
    if isinstance(key, str) or isinstance(key, int) and data is not None and not hasattr(key, "__len__"):
        if data is None:
            raise ValueError("Could not interpret value `%s` for `x`. Value is a string, but `data` was not passed."
                             % key)
        try:
            return data[key]
        except (KeyError, IndexError, TypeError):
            raise ValueError("Could not interpret value `%s` for parameter: it is not a column of `data`" % (key,))
    return key


def _wide(data):
    """Wide-form data as [(label, values)]: one vector, or one group per column, key or row."""
    if data is None:
        return []
    if _is_frame(data):
        return [(str(c), _floats(data[c])) for c in data.columns]
    if isinstance(data, dict):
        return [(str(k), _floats(v)) for k, v in data.items()]
    if _is_series(data):
        return [(_name(data), _floats(data))]
    if hasattr(data, "ndim") and data.ndim == 2:
        return [(str(i), _floats(data[:, i])) for i in range(data.shape[1])]
    seq = list(data)
    if seq and all(hasattr(x, "__len__") and not isinstance(x, str) for x in seq):
        return [(str(i), _floats(x)) for i, x in enumerate(seq)]
    return [(None, _floats(seq))]


def _variable(data, key):
    """A variable's values as a list (None when not given), and its name."""
    if key is None:
        return None, None
    v = _column(data, key)
    name = key if isinstance(key, str) else _name(v)
    return (v.tolist() if hasattr(v, "tolist") else list(v)), name


def _variables(data, **roles):
    """The variables' values as lists (None for one not given), lined up as seaborn's pandas DataFrame of them lines
    them up: Series by their index (an index they don't all share: the union of them, sorted, a value one of them
    lacks NaN), another vector by position; and their names."""
    keys = list(roles.values())
    raw = [None if k is None else _column(data, k) for k in keys]
    if _is_frame(data):
        for role, v in zip(roles, raw):
            if v is not None and not _is_series(v) and len(v) and len(v) != len(data):
                raise ValueError("Length of %s vectors must match length of `data` when both are used, but `data` "
                                 "has length %d and the vector passed to `%s` has length %d."
                                 % (type(v).__name__, len(data), role, len(v)))
    # (a Series' name as seaborn takes it, str() of it: an unnamed one's "None")
    names = [None if k is None else k if isinstance(k, str) else str(v.name) if _is_series(v) else None
             for k, v in zip(keys, raw)]
    series = [v for v in raw if v is not None and _is_series(v)]
    idx = [list(v.index) for v in series]
    if not idx or all(ix == idx[0] for ix in idx[1:]):
        out = [None if v is None else v.tolist() if hasattr(v, "tolist") else list(v) for v in raw]
        if idx:
            for v in out:
                if v is not None and len(v) != len(idx[0]):
                    raise ValueError("array length %d does not match index length %d" % (len(v), len(idx[0])))
        return out, names
    if any(len(_builtins.set(ix)) != len(ix) for ix in idx):
        raise ValueError("cannot reindex on an axis with duplicate labels")
    union = []
    for ix in idx:
        union += [i for i in ix if i not in union]
    try:
        union = sorted(union)
    except TypeError:
        pass
    out = []
    for v in raw:
        if v is None:
            out.append(None)
        elif _is_series(v):
            got = dict(zip(list(v.index), v.tolist()))
            out.append([got.get(i, _math.nan) for i in union])
        else:
            v = v.tolist() if hasattr(v, "tolist") else list(v)
            if len(v) != len(union):
                raise ValueError("array length %d does not match index length %d" % (len(v), len(union)))
            out.append(v)
    return out, names


def _vertical(orient, x, y):
    """Whether the categories run along x (the values up y), as seaborn infers it."""
    if orient is not None:
        o = str(orient).lower()
        if o[:1] in ("v", "x"):
            return True
        if o[:1] in ("h", "y"):
            return False
        raise ValueError("`orient` must start with 'v' or 'h' or be None, but `%r` was passed." % (orient,))
    return not (x is not None and y is None)


def _same_length(*vectors):
    """Raise seaborn's (pandas') ValueError when the given vectors (None for an absent one) differ in length."""
    if len({len(v) for v in vectors if v is not None}) > 1:
        raise ValueError("All arrays must be of the same length")


def _xy(vert, pos, val):
    return (pos, val) if vert else (val, pos)


def _ax(ax):
    return ax if ax is not None else plt.gca()


def _hue_title(data, hue):
    """The legend's title, as seaborn's: the hue variable's name (a column's, or a Series'), if it has one."""
    name = hue if isinstance(hue, str) else _name(hue) if hue is not None else None
    return {"title": name} if name else {}


def _missing_value(v):
    return v is None or (isinstance(v, float) and v != v)


def _is_number(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) or type(v).__name__ in (
        "int8", "int16", "int32", "int64", "uint8", "uint16", "uint32", "uint64", "float16", "float32", "float64")


def _level_order(values, given=None):
    """seaborn's categorical order for barplot and scatterplot: the given order, else the levels as they first
    appear, sorted when they are all numbers."""
    if given is not None:
        return list(given)
    out = []
    for v in values:
        if not _missing_value(v) and v not in out:
            out.append(v)
    if out and all(_is_number(v) for v in out):
        out.sort()
    return out


# ---------------------------------------------------------------- estimates (barplot)

def _estimate(vals, estimator):
    """seaborn's estimate of a group's values: "mean" (the default), another name pandas' Series.agg takes (its "std",
    "var" and "sem" with one degree of freedom less, "count" and "size" the number of values), another NumPy
    function's name, or a callable."""
    a = np.asarray(vals, dtype=float)
    if callable(estimator):
        return float(estimator(a))
    if estimator in ("size", "count"):
        return float(len(a))
    if estimator in ("std", "var", "sem"):
        if len(a) < 2:
            return _math.nan
        var = float(a.var(ddof=1))
        return var if estimator == "var" else _math.sqrt(var) / _math.sqrt(len(a)) if estimator == "sem" \
            else _math.sqrt(var)
    f = getattr(np, estimator, None)
    if f is None:
        raise ValueError("%r is not an estimator Sagebrush's seaborn knows" % (estimator,))
    return float(f(a))


def _interval(vals, estimate, errorbar, estimator, n_boot, seed):
    """(low, high) of seaborn's error bar for a group's values, or None: ("ci", level) a percentile bootstrap of the
    estimator, resampled as seaborn does (a new generator from seed for each group); ("pi", level) the values'
    percentile interval; ("sd", k) and ("se", k) k standard deviations or errors."""
    if errorbar is None:
        return None
    if callable(errorbar):
        lo, hi = errorbar(np.asarray(vals, dtype=float))
        return float(lo), float(hi)
    method, level = (errorbar, None) if isinstance(errorbar, str) else errorbar
    if level is None:
        level = {"ci": 95, "pi": 95, "sd": 1, "se": 1}.get(method)
    if method not in ("ci", "pi", "sd", "se"):
        raise ValueError("`errorbar` must be one of 'ci', 'pi', 'se', or 'sd', or a callable.")
    a = np.asarray(vals, dtype=float)
    n = len(a)
    if n <= 1:
        return None
    if method == "sd":
        h = float(a.std(ddof=1)) * level
        return estimate - h, estimate + h
    if method == "se":
        h = float(a.std(ddof=1)) / _math.sqrt(n) * level
        return estimate - h, estimate + h
    if method == "pi":
        lo, hi = np.percentile(a[~np.isnan(a)], [50 - level / 2, 50 + level / 2]).tolist()
        return lo, hi
    rng = seed if isinstance(seed, np.random.Generator) else np.random.default_rng(seed)
    f = (lambda s: float(estimator(s))) if callable(estimator) else getattr(np, estimator)
    boots = []
    for _ in range(int(n_boot)):
        idx = rng.integers(0, n, n, dtype=np.intp)
        boots.append(f(a.take(idx)))
    b = np.array(boots)
    lo, hi = np.percentile(b[~np.isnan(b)], [50 - level / 2, 50 + level / 2]).tolist()
    return lo, hi


def barplot(data=None, *, x=None, y=None, hue=None, order=None, hue_order=None, estimator="mean",
            errorbar=("ci", 95), n_boot=1000, seed=None, units=None, weights=None, orient=None, color=None,
            palette=None, saturation=.75, fill=True, hue_norm=None, width=.8, dodge="auto", gap=0, log_scale=None,
            native_scale=False, formatter=None, legend="auto", capsize=0, err_kws=None, ax=None, **kwargs):
    """Each category's estimate (the mean of its values) as a bar, with an error bar (by default a 95% bootstrap
    confidence interval, resampled as seaborn resamples it, so a seed gives seaborn's interval), as seaborn's
    barplot; hue= splits each category's bar into one bar per level, side by side. Returns the Axes."""
    for k, v in (("units", units), ("weights", weights), ("log_scale", log_scale), ("formatter", formatter)):
        if v is not None:
            raise _unsupported("barplot(%s=...)" % k)
    if estimator is len:
        estimator = "size"
    ax = _ax(ax)
    if hue is not None and not isinstance(hue, str) and hasattr(hue, "__len__") and len(hue) == 0:
        hue = None  # (an empty vector: no hue, as seaborn leaves it out)
    wide = redundant = dodge_needed = False
    # (the categories, the values of each, and the hue levels)
    if x is None and y is None:
        groups = _wide(data)
        vert = _vertical(orient, None, None)
        cats = [lab if lab is not None else "0" for lab, _ in groups]
        cells = {(c, None): v for c, (_, v) in zip(cats, groups)}
        hlev = [None]
        cn = vn = None
        wide = True
    else:
        # (x, y and hue lined up as seaborn's DataFrame of them: Series by their index)
        (xs_, ys_, hk), (xn_, yn_, _) = _variables(data, x=x, y=y, hue=hue)
        if orient is None:
            # (seaborn's inference: categories along the axis whose variable isn't numeric, else along x)
            numx = xs_ is not None and all(_is_number(v) or _missing_value(v) for v in xs_)
            numy = ys_ is not None and all(_is_number(v) or _missing_value(v) for v in ys_)
            vert = not (numx and not numy) if ys_ is not None else False
        else:
            vert = _vertical(orient, x, y)
        cat = x if vert else y
        keys, cn = (xs_, xn_) if vert else (ys_, yn_)
        vals, vn = (ys_, yn_) if vert else (xs_, xn_)
        if keys is None:
            keys = [0] * len(vals)
        cats = _level_order(keys, order if order is not None else _known_order(data, cat))
        _same_length(keys, vals, hk)
        hlev = _level_order(hk, hue_order if hue_order is not None else _known_order(data, hue)) \
            if hk is not None else [None]
        if hk is not None:
            # (seaborn's dodge="auto": side by side only when a category has more than one hue level, among all the
            # rows; its legend="auto": none when the hue is the categories themselves, as strings)
            pairs = [(k, h) for k, h in zip(keys, hk) if not _missing_value(k)]
            dodge_needed = len(_builtins.set(k for k, _ in pairs)) != \
                len(_builtins.set(p for p in pairs if not _missing_value(p[1])))
            redundant = all(not _missing_value(k) and not _missing_value(h) and h == str(k) for k, h in zip(keys, hk))
        cells = {}
        for i, (k, v) in enumerate(zip(keys, vals)):
            if _missing_value(k) or _missing_value(v) or (hk is not None and _missing_value(hk[i])):
                continue
            cells.setdefault((k, hk[i] if hk is not None else None), []).append(float(v))
    # (the colors: a hue level's from the palette or the color cycle; wide data's columns each their own; else one)
    if hlev != [None]:
        if palette is None and color is not None:
            # (seaborn's color= with hue=: a dark: palette to that color, with its FutureWarning)
            from matplotlib.colors import to_hex
            palette = "dark:%s" % (color if isinstance(color, str) else to_hex(color))
            import warnings
            warnings.warn("\n\nSetting a gradient palette using color= is deprecated and will be removed in v0.14.0. "
                          "Set `palette='%s'` for the same effect.\n" % palette, FutureWarning, stacklevel=2)
        if isinstance(palette, dict):
            hcols = [_rgb(palette[h]) for h in hlev]
        elif palette is None and len(hlev) > len(plt.rcParams["axes.prop_cycle"].by_key()["color"]):
            hcols = list(color_palette("husl", len(hlev)))  # (more levels than the color cycle has: seaborn's husl)
        else:
            hcols = list(color_palette(palette, len(hlev)))
        hcols = [_desaturate(c, saturation) if saturation < 1 and fill else c for c in hcols]
    elif wide and color is None:
        hcols = list(color_palette(palette, len(cats)))
        hcols = [_desaturate(c, saturation) if saturation < 1 and fill else c for c in hcols]
    else:
        base = _rgb(color) if color is not None else _rgb(ax._color(None, True))
        hcols = [_desaturate(base, saturation) if saturation < 1 and fill else base]
    nh = len(hlev)
    dodged = dodge_needed if dodge == "auto" else bool(dodge)
    each = width / nh if dodged else width
    ek = dict(err_kws or {})
    ecol = ek.pop("color", ek.pop("c", ".26"))
    elw = ek.pop("linewidth", ek.pop("lw", 1.5 * plt.rcParams["lines.linewidth"]))
    cap = capsize / nh if dodged and capsize else capsize
    for j, h in enumerate(hlev):
        pos, est, errs = [], [], []
        for i, c in enumerate(cats):
            v = cells.get((c, h))
            if not v:
                continue
            e = _estimate(v, estimator)
            pos.append(i + ((j - (nh - 1) / 2) * each if dodged else 0))
            est.append(e)
            errs.append(_interval(v, e, errorbar, estimator, n_boot, seed))
        if not pos:
            continue
        edges = [p - each * (1 - gap) / 2 for p in pos]
        w = each * (1 - gap)
        kw = dict(kwargs)
        if fill:
            kw.setdefault("color", [hcols[cats.index(c)] for c in cats if cells.get((c, h))] if wide and len(hcols) > 1
                          else hcols[j])
        else:
            kw.setdefault("edgecolor", hcols[j])
            kw.setdefault("color", "none")
        if vert:
            ax.bar(edges, est, width=w, align="edge", label=None if h is None else str(h), **kw)
        else:
            ax.barh(pos, est, height=w, label=None if h is None else str(h), **kw)
        for p, iv in zip(pos, errs):
            if iv is None:
                continue
            lo, hi = iv
            if cap:
                cw = cap / 2
                ps = [p - cw, p + cw, _math.nan, p, p, _math.nan, p - cw, p + cw]
                vs = [lo, lo, _math.nan, lo, hi, _math.nan, hi, hi]
            else:
                ps, vs = [p, p], [lo, hi]
            px, py = _xy(vert, ps, vs)
            ax.plot(px, py, color=ecol, linewidth=elw, **ek)
    pos = list(range(len(cats)))
    labels = [str(c) for c in cats]
    if vert:
        ax.set_xticks(pos, labels)
        ax.set_xlim(-0.5, len(cats) - 0.5)
        if cn:
            ax.set_xlabel(cn)
        if vn:
            ax.set_ylabel(vn)
    else:
        ax.set_yticks(pos, labels)
        ax.set_ylim(len(cats) - 0.5, -0.5)
        if cn:
            ax.set_ylabel(cn)
        if vn:
            ax.set_xlabel(vn)
    if hlev != [None] and (not redundant if legend == "auto" else legend):
        ax.legend(**_hue_title(data, hue))
    return ax


# ---------------------------------------------------------------- scatterplot and its hue colors

def _cubehelix_lut(start=0.0, rot=0.4, gamma=1.0, hue=0.8):
    """The 256 RGB colors of seaborn's cubehelix colormap: the helix sampled as matplotlib samples a colormap made of
    functions (256 entries at j / 255), each channel clipped to [0, 1]."""
    def channel(p0, p1, x):
        xg = x ** gamma
        a = hue * xg * (1 - xg) / 2
        phi = 2 * _math.pi * (start / 3 + rot * x)
        return min(1.0, max(0.0, xg + a * (p0 * _math.cos(phi) + p1 * _math.sin(phi))))
    return [(channel(-0.14861, 1.78277, j / 255), channel(-0.29227, -0.90649, j / 255), channel(1.97294, 0.0, j / 255))
            for j in range(256)]


def _cubehelix_table(start=0.0, rot=0.4, gamma=1.0, hue=0.8, light=0.85, dark=0.15, reverse=False):
    """seaborn's cubehelix colormap (as_cmap=True): 256 RGB colors from light to dark, each the colormap's entry
    floor(256 x) at its x from light to dark."""
    lut = _cubehelix_lut(start, rot, gamma, hue)
    xs = np.linspace(light, dark, 256).tolist()
    if reverse:
        xs = xs[::-1]
    return [lut[min(255, max(0, int(x * 256)))] for x in xs]


_CUBEHELIX_ARGS = ("start", "rot", "gamma", "hue", "light", "dark")


def _cubehelix_args(name):
    """The arguments of a "ch:" palette string, as seaborn's _parse_cubehelix_args reads them: values in
    cubehelix_palette's order (start, rot, gamma, hue, light, dark) or as s=, r=, g=, h=, l=, d= (or the full names),
    "_r" at the end reversed."""
    s = name[3:] if name.startswith("ch:") else name
    kw = {}
    rev = s.endswith("_r")
    if rev:
        s = s[:-2]
    if not s:
        return {"reverse": rev}
    parts = s.split(",")
    keys = {"s": "start", "r": "rot", "g": "gamma", "h": "hue", "l": "light", "d": "dark"}
    named = {}
    for part in parts:
        if "=" in part:
            k, v = part.split("=")
            named[keys.get(k.strip(" "), k.strip(" "))] = float(v.strip(" "))
    for i, part in enumerate(p for p in parts if "=" not in p):
        if i >= len(_CUBEHELIX_ARGS):
            raise _unsupported("color_palette's ch: string with more than six values")
        kw[_CUBEHELIX_ARGS[i]] = float(part.strip(" "))
    for k, v in named.items():
        if k == "reverse":
            kw[k] = v
            continue
        if k not in _CUBEHELIX_ARGS:
            raise TypeError("cubehelix_palette() got an unexpected keyword argument %r" % (k,))
        if k in kw:
            raise TypeError("cubehelix_palette() got multiple values for argument %r" % (k,))
        kw[k] = v
    if rev:
        kw["reverse"] = True
    return kw


class _Cmap:
    """A continuous palette as a table of N RGB colors, looked up as matplotlib's ListedColormap: floor(N t), the
    first entry below the range and the last above it."""

    def __init__(self, table):
        self.table = table

    def __call__(self, t):
        n = len(self.table)
        return tuple(self.table[0 if t != t or t <= 0 else n - 1 if t >= 1 else min(n - 1, int(t * n))])


def _seaborn_cmap(name):
    """seaborn's own colormap (rocket, icefire, or either reversed with _r) as its table of 256 RGB colors."""
    from seaborn._cm import TABLES
    rev = name.endswith("_r")
    tab = list(TABLES[name[:-2] if rev else name])
    return tab[::-1] if rev else tab


def _continuous(palette):
    """The colormap a numeric hue (or a heatmap) is drawn with: seaborn's default cubehelix ("ch:"), another "ch:"
    string, "hls", "husl", a "light:", "dark:" or "blend:" string, seaborn's rocket or icefire, or a matplotlib
    colormap or its name."""
    if palette is None:
        palette = "ch:"
    if hasattr(palette, "N") and callable(palette):
        return _Cmap([tuple(float(v) for v in palette(i)[:3]) for i in range(palette.N)])
    if isinstance(palette, str):
        if palette.startswith("ch:"):
            return _Cmap(_cubehelix_table(**_cubehelix_args(palette)))
        # (seaborn's other palettes as colormaps: hls and husl 256 colors around their circles, light:, dark: and
        # blend: strings blended over 256)
        if palette == "hls":
            return _Cmap(_hls_palette(256))
        if palette == "husl":
            return _Cmap(_husl_palette(256))
        if palette.startswith(("light:", "dark:")):
            return _Cmap(_light_dark_table(*_light_dark_args(palette)))
        if palette.startswith("blend:"):
            return _Cmap(_blend_table(palette.split(":")[1].split(",")))
        if palette in ("rocket", "icefire", "rocket_r", "icefire_r"):
            return _Cmap(_seaborn_cmap(palette))
        from matplotlib import colormaps
        name, rev = (palette[:-2], True) if palette.endswith("_r") and palette[:-2] in colormaps else (palette, False)
        if name in colormaps:
            from _graphics import cmap_table
            tab = cmap_table(name)
            if tab is not None:
                tab = [tuple(float(v) for v in c[:3]) for c in tab]
                return _Cmap(tab[::-1] if rev else tab)
        # (a colormap seaborn makes that isn't here yet: refused by name, not called unknown)
        base = palette[:-2] if palette.endswith("_r") else palette
        if base in _SEABORN_CMAPS:
            raise _unsupported("color_palette(%r, as_cmap=True) (its colormaps here: hls, husl, ch: cubehelix, "
                               "light:, dark: and blend: strings, rocket, icefire and matplotlib's colormaps)"
                               % (palette,))
    raise ValueError("%r is not a colormap Sagebrush's seaborn can draw with" % (palette,))


def _qualitative(palette):
    # (seaborn's QUAL_PALETTES: its own palettes and matplotlib's qualitative colormaps, by name)
    return isinstance(palette, str) and (palette in _PALETTES or palette in _MPL_QUAL)


def _bad_or(cmap, t):
    # (a value the norm masks, a nonpositive one under LogNorm: the colormap's "bad" color, (0, 0, 0, 0))
    if t is None:
        return (0.0, 0.0, 0.0, 0.0)
    try:
        if np.ma.is_masked(t):
            return (0.0, 0.0, 0.0, 0.0)
    except AttributeError:
        pass
    t = float(t)
    return (0.0, 0.0, 0.0, 0.0) if t != t else cmap(t)


def _hue_mapping(values, palette=None, order=None, norm=None):
    """(levels, {level: color}, numeric, color of a value) for a hue variable (all its values, those of rows not
    drawn too), as seaborn maps it: numbers (unless the palette is qualitative, a list or a dict) along a continuous
    colormap through hue_norm (a Normalize, LogNorm, ..., or (vmin, vmax); unset bounds from the values), hue_order
    not used; else one color per level: the color cycle when it has enough colors (else seaborn's husl palette), a
    named palette, a list (cycled) or a dict (its colors' alpha kept)."""
    present = [v for v in values if not _missing_value(v)]
    numeric = bool(present) and all(_is_number(v) for v in present) and not isinstance(palette, (list, tuple, dict)) \
        and not _qualitative(palette)
    if numeric:
        from matplotlib.colors import Normalize
        levels = sorted(_builtins.set(float(v) if isinstance(v, float) else v for v in present))
        cmap = _continuous(palette)
        if norm is None:
            norm = Normalize()
        elif isinstance(norm, tuple):
            norm = Normalize(*norm)
        elif not (hasattr(norm, "autoscale_None") and callable(norm)):
            raise ValueError("``hue_norm`` must be None, tuple, or Normalize object.")
        if not norm.scaled():
            norm(np.asarray(present))
        # (the levels normalized together, as seaborn's lookup table; another value, a legend's tick, alone)
        look = {v: _bad_or(cmap, t) for v, t in zip(levels, np.atleast_1d(norm(np.asarray(levels))).tolist())}

        def color(v):
            return look[v] if v in look else _bad_or(cmap, norm(v))
        return levels, look, True, color
    levels = _level_order(values, order)
    n = len(levels)
    if isinstance(palette, dict):
        missing = [v for v in levels if v not in palette]
        if missing:
            raise ValueError("The palette dictionary is missing keys: {%s}" % ", ".join(repr(v) for v in missing))
        from matplotlib.colors import to_rgba
        look = {v: tuple(float(c) for c in to_rgba(palette[v])) for v in levels}
    else:
        if palette is None:
            cycle = plt.rcParams["axes.prop_cycle"].by_key()["color"]
            cols = color_palette(None, n) if n <= len(cycle) else color_palette("husl", n)
        elif isinstance(palette, (list, tuple)):
            if len(palette) < n:
                import warnings
                warnings.warn("The palette list has fewer values (%d) than needed (%d) and will cycle, which may "
                              "produce an uninterpretable plot." % (len(palette), n), UserWarning, stacklevel=3)
            cols = [_rgb(palette[i % len(palette)]) for i in range(n)]
        else:
            cols = color_palette(palette, n)
        # (a level hue_order lists twice takes its last color, as seaborn's dict of them)
        look = {v: tuple(cols[i]) for i, v in enumerate(levels)}
    return levels, look, False, None


# (matplotlib's MaxNLocator with its default steps, as seaborn's brief legends take it with nbins=6: ported from
# Matplotlib 3.11.1's ticker.py and transforms.py, matplotlib License)
_MAXN_STEPS = (1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10)


def _nonsingular(vmin, vmax, expander=1e-13, tiny=1e-14):
    # (matplotlib.transforms.nonsingular: a range of no width widened a little each way)
    if not (_math.isfinite(vmin) and _math.isfinite(vmax)):
        return -expander, expander
    if vmax < vmin:
        vmin, vmax = vmax, vmin
    maxabs = max(abs(vmin), abs(vmax))
    if maxabs < (1e6 / tiny) * 2.2250738585072014e-308:  # (the smallest normal double, numpy.finfo(float).tiny)
        return -expander, expander
    if vmax - vmin <= maxabs * tiny:
        if vmax == 0 and vmin == 0:
            return -expander, expander
        vmin -= expander * abs(vmin)
        vmax += expander * abs(vmax)
    return vmin, vmax


def _max_n_ticks(vmin, vmax, nbins=6):
    """MaxNLocator(nbins=nbins).tick_values(vmin, vmax): the nicest steps of 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8 or 10 times
    a power of ten giving at most nbins intervals and at least two ticks in the range, ticks just outside it too."""
    vmin, vmax = _nonsingular(float(vmin), float(vmax))
    dv = abs(vmax - vmin)
    meanv = (vmax + vmin) / 2
    offset = 0 if abs(meanv) / dv < 100 else _math.copysign(10 ** (_math.log10(abs(meanv)) // 1), meanv)
    scale = 10 ** (_math.log10(dv / nbins) // 1)
    _vmin, _vmax = vmin - offset, vmax - offset
    extended = [0.1 * v for v in _MAXN_STEPS[:-1]] + list(_MAXN_STEPS) + [10 * _MAXN_STEPS[1]]
    steps = [v * scale for v in extended]
    raw = (_vmax - _vmin) / nbins
    istep = [i for i, v in enumerate(steps) if v >= raw][0]

    def close(ms, edge, step):
        # (matplotlib's _Edge_integer.closeto: more slop when the offset is large for the step)
        if offset:
            tol = min(0.4999, max(1e-10, 10 ** (_math.log10(abs(offset) / step) - 12)))
        else:
            tol = 1e-10
        return abs(ms - edge) < tol
    for step in steps[:istep + 1][::-1]:
        best_vmin = (_vmin // step) * step
        d, m = divmod(_vmin - best_vmin, step)
        low = d + 1 if close(m / step, 1, step) else d
        d, m = divmod(_vmax - best_vmin, step)
        high = d if close(m / step, 0, step) else d + 1
        ticks = np.arange(low, high + 1) * step + best_vmin
        if int(((ticks <= _vmax) & (ticks >= _vmin)).sum()) >= 2:
            break
    return (ticks + offset).tolist()


def _scalar_labels(locs, limits):
    """matplotlib's ScalarFormatter(useOffset=False, scientific=False).format_ticks(locs) on an axis viewing
    limits: every label with the fewest decimals that tell the ticks apart to a thousandth of their range."""
    if not locs:
        return []
    a = np.asarray(list(locs) + ([] if len(locs) >= 2 else list(limits)), dtype=float)
    rng = float(np.max(a) - np.min(a))
    if rng == 0:
        rng = float(np.max(np.abs(a)))
    if rng == 0:
        rng = 1
    if len(locs) < 2:
        a = a[:-2]
    oom = int(_math.floor(_math.log10(rng)))
    sigfigs = max(0, 3 - oom)
    thresh = 1e-3 * 10 ** oom
    while sigfigs >= 0:
        if float(np.abs(a - np.round(a, decimals=sigfigs)).max()) < thresh:
            sigfigs -= 1
        else:
            break
    sigfigs += 1
    out = []
    for x in locs:
        x = float(x)
        if abs(x) < 1e-8:
            x = 0
        t = "%1.*f" % (sigfigs, x)
        # (matplotlib's minus sign, axes.unicode_minus)
        out.append(t.replace("-", "\u2212") if plt.rcParams.get("axes.unicode_minus", True) else t)
    return out


def _brief_levels(levels, integer):
    """seaborn's brief legend of a numeric variable (locator_to_legend_entries): MaxNLocator(nbins=6)'s ticks over
    the levels' range, as the variable's type (an integer one's truncated), those inside the range, and their labels
    as ScalarFormatter writes them."""
    limits = (min(levels), max(levels))
    ticks = _max_n_ticks(*limits)
    if integer:
        ticks = [int(t) for t in ticks]
    ticks = [t for t in ticks if limits[0] <= t <= limits[1]]
    return ticks, _scalar_labels(ticks, limits)


class _Handle:
    """A legend entry's marker: the primitive the legend draws for it."""

    def __init__(self, prim):
        self._prim = prim


def _categories(values):
    """A variable's levels as seaborn draws a categorical (not numeric) one on an axis, in the order they first
    come, each at its index; None for a numeric variable."""
    present = [v for v in values if not _missing_value(v)]
    if not present or all(_is_number(v) for v in present):
        return None
    return _level_order(present)


def _list_length(levels, values, name):
    """values (a list for the levels) fitted to the levels, as seaborn's _check_list_length: cycled, or cut, warned"""
    import warnings
    if len(levels) > len(values):
        warnings.warn("\nThe %s list has fewer values (%d) than needed (%d) and will cycle, which may produce an "
                      "uninterpretable plot." % (name, len(values), len(levels)), UserWarning, stacklevel=4)
        # (cycled, as seaborn's itertools.cycle: none of none)
        values = [values[i % len(values)] for i in range(len(levels))] if values else []
    elif len(values) > len(levels):
        warnings.warn("The %s list has more values (%d) than needed (%d), which may not be intended."
                      % (name, len(values), len(levels)), UserWarning, stacklevel=4)
        values = values[:len(levels)]
    return list(values)


def _cat_levels(values, order=None):
    """seaborn's categorical_order of a variable's values: the order given, else as they first appear, sorted when
    they are all numbers (bools too, as pandas counts them)"""
    if order is not None:
        return list(order)
    out = []
    for v in values:
        if not _missing_value(v) and v not in out:
            out.append(v)
    if out and all(_is_number(v) or isinstance(v, bool) for v in out):
        out.sort()
    return out


def _size_mapping(values, sizes=None, order=None, norm=None, categorical=False, default=None):
    """(levels, {level: area}, numeric, area of a value, the norm of a numeric one) for a size variable, as seaborn's SizeMapping for scatter
    plots: numbers (unless sizes is a list or a dict) linearly through size_norm (a Normalize or (vmin, vmax); unset
    bounds from the levels, clipped) onto the sizes tuple's range of areas, rcParams' lines.markersize squared times
    0.5 to 2 by default; other levels in order, evenly spaced from the largest area down, or the sizes given per
    level."""
    from matplotlib.colors import Normalize
    present = [v for v in values if not _missing_value(v)]
    # (the range of sizes when none is given: the plot's, a line plot's widths; else marker areas)
    if default is None:
        default = tuple(float(v) * plt.rcParams["lines.markersize"] ** 2 for v in (0.5, 2))
    if norm is not None:
        numeric = True
    elif isinstance(sizes, (dict, list)):
        numeric = False
    else:
        # (a pandas categorical, or values all 0 and 1 (bools too: seaborn's "boolean" variable), are categorical)
        numeric = not categorical and bool(present) and all(_is_number(v) and not isinstance(v, bool) for v in present) \
            and not all(v in (0, 1) for v in present)
    if numeric:
        if isinstance(sizes, dict):
            levels = sorted(sizes)
            lo, hi = min(sizes.values()), max(sizes.values())
        else:
            levels = sorted(_builtins.set(present))
            if isinstance(sizes, tuple):
                if len(sizes) != 2:
                    raise ValueError("A `sizes` tuple must have only 2 values")
                lo, hi = sizes
            elif sizes is not None:
                raise ValueError("Value for `sizes` not understood: %s" % (sizes,))
            else:
                lo, hi = default
        if norm is None:
            norm = Normalize()
        elif isinstance(norm, tuple):
            norm = Normalize(*norm)
        elif not (hasattr(norm, "autoscale_None") and callable(norm)):
            raise ValueError("Value for size `norm` parameter not understood: %s" % (norm,))
        else:
            import copy
            norm = copy.copy(norm)
        norm.clip = True
        if not norm.scaled():
            norm(np.asarray(levels, dtype=float))

        def scaled(v):
            return float(norm(v))
        look = dict(sizes) if isinstance(sizes, dict) else {v: lo + scaled(v) * (hi - lo) for v in levels}

        def area(v):
            return look[v] if v in look else lo + scaled(v) * (hi - lo)
        return levels, look, True, area, norm
    levels = _cat_levels(present, order)
    if isinstance(sizes, dict):
        missing = _builtins.set(levels) - _builtins.set(sizes)
        if missing:
            raise ValueError("Missing sizes for the following levels: %s" % (missing,))
        look = dict(sizes)
    elif isinstance(sizes, list):
        look = dict(zip(levels, _list_length(levels, sizes, "sizes")))
    else:
        if isinstance(sizes, tuple):
            if len(sizes) != 2:
                raise ValueError("A `sizes` tuple must have only 2 values")
        elif sizes is not None:
            raise ValueError("Value for `sizes` not understood: %s" % (sizes,))
        else:
            sizes = default
        ramp = np.linspace(sizes[0], sizes[1], len(levels)).tolist()[::-1]
        look = dict(zip(levels, ramp))
    return levels, look, False, lambda v: look[v], None


def _palette_without_hue(hs, palette):
    """seaborn's warning for a palette given with no hue (or a hue with no values): it is not used"""
    if palette is not None and (hs is None or not any(not _missing_value(v) for v in hs)):
        import warnings
        warnings.warn("Ignoring `palette` because no `hue` variable has been assigned.", UserWarning, stacklevel=3)


def _cat_order(data, key):
    """the levels' order of a variable that has one: a pandas categorical's categories (all of them, as seaborn's
    categorical_order), else load_dataset's ordered levels; None for another"""
    known = _known_order(data, key)
    if known is not None:
        return known
    v = _column(data, key) if key is not None else None
    cat = getattr(v, "cat", None) if v is not None and str(getattr(v, "dtype", "")) == "category" else None
    return list(cat.categories) if cat is not None else None


def _is_categorical(data, key):
    """whether a variable is a pandas categorical"""
    v = _column(data, key) if key is not None else None
    return v is not None and str(getattr(v, "dtype", "")) == "category"


def _on_axes(ax, handles, texts):
    """The legend's entries as seaborn adds them (ax.add_artist): artists of the Axes with no data, each its label,
    in Axes.lines and get_legend_handles_labels as matplotlib's, drawing nothing and scaling nothing; the Line2D of
    each, the legend's handles"""
    from matplotlib.pyplot import Line2D
    out = []
    for h, t in zip(handles, texts):
        prim = h._prim
        prim.options["label"] = prim.options["label_given"] = str(t)
        prim._style_spec = {"child_label": ax._child(), "label_set": True}
        prim._legend_artist = True  # (a legend's entry, not data: what reads the plot's points passes it by)
        ax._prims.append(prim)
        line = Line2D(prim)
        prim._line2d = line
        out.append(line)
    return out


def _hue_legend_entries(hs, levels, look, numeric, hue_color, legend):
    """[(text, color), ...] of a hue variable's legend: each level, or for a numeric hue's "brief" legend (as "auto"
    makes it for more than six levels) MaxNLocator's ticks over the levels' range, seaborn's rule"""
    if numeric and (legend == "brief" or (legend in (True, "auto") and len(levels) > 6)):
        integer = all(isinstance(hs[i], (int, np.integer)) and not isinstance(hs[i], bool) for i in range(len(hs)))
        ticks, texts = _brief_levels(levels, integer)
        return list(zip(texts, [hue_color(v) for v in ticks]))
    return [(str(v), look[v]) for v in levels]


def _relational_legend(ax, legend, hue, size, style, default_color, alpha, area, marker, edge, lw, label, s_list):
    """seaborn's legend of a scatter plot with size or style variables, on the Axes (_relational_entries); label:
    whether label= was given (None too), which seaborn's legend markers take twice"""
    if label:
        raise TypeError("seaborn.utils._scatter_legend_artist() got multiple values for keyword argument 'label'")
    if s_list:
        raise TypeError("only 0-dimensional arrays can be converted to Python scalars")
    handles, texts, title = _relational_entries(legend, hue, size, style, default_color, alpha, area, marker, edge, lw)
    if handles:
        # (the entries artists of the Axes, as seaborn adds them; the legend of every labelled artist, an earlier
        # plot's and these, as seaborn's ax.legend(title=...); at rcParams' legend.loc, "best")
        _on_axes(ax, handles, texts)
        ax.legend(loc=plt.rcParams["legend.loc"], **({"title": title} if title else {}))


def _relational_entries(legend, hue, size, style, default_color, alpha, area, marker, edge, lw, kind="scatter"):
    """(handles, texts, title) of seaborn's legend of a scatter plot (VectorPlotter.add_legend_data): the hue's,
    the size's and the style's entries in that order, one entry per variable and label (a hue and a style of one
    variable share theirs: its color and its marker); titled with the variable's name when there is one variable,
    else each variable's entries under a row of its name; an entry's color its hue's, else the plot's color when
    there is no hue, else dark gray (".2"), its area its size's, else `area` (s as given, else the default), its
    marker its style's, else the plot's, edges as the points'.  kind="line": a line plot's (a Line2D each), its size
    a width (`area` then the line width), its style a marker and dashes."""
    from matplotlib.colors import to_hex
    from matplotlib.pyplot import _unfilled
    from _graphics import Points
    (hn, hue_entries), (sn, ss, size_map), (stn, style_map) = hue, size, style
    names = _builtins.set(n for n, m in ((hn, hue_entries), (sn, size_map), (stn, style_map))
                          if m is not None and n is not None)
    title = names.pop() if len(names) == 1 else ""
    keys, attrs = [], {}

    def update(key, text, **kw):
        if key in attrs:
            attrs[key][1].update(kw)
        else:
            keys.append(key)
            attrs[key] = [text, kw]

    def head(name):
        # (a row of the variable's name, with no marker, when the legend has no one title)
        if not title and name is not None:
            update((name, None), name, title=True)
    if hue_entries is not None:
        head(hn)
        for t, c in hue_entries:
            update((hn, t), t, color=c)
    if size_map is not None:
        levels, look, numeric, area_of, snorm = size_map
        head(sn)
        if numeric and (legend == "brief" or (legend in (True, "auto") and len(levels) > 6)):
            integer = all(isinstance(v, (int, np.integer)) and not isinstance(v, bool) for v in ss
                          if not _missing_value(v))
            if type(snorm).__name__ == "LogNorm" and min(levels) > 0:
                # (a log norm's brief legend: the decades within the levels' range, seaborn's LogLocator ticks)
                lo, hi = min(levels), max(levels)
                k0, k1 = _math.floor(_math.log10(lo) + 1e-12), _math.ceil(_math.log10(hi) - 1e-12)
                ticks = [10.0 ** k for k in range(k0, k1 + 1) if lo <= 10.0 ** k <= hi]
                texts = ["%g" % t for t in ticks]
            else:
                ticks, texts = _brief_levels(levels, integer)
        else:
            ticks, texts = levels, [str(v) for v in levels]
        for v, t in zip(ticks, texts):
            update((sn, t), t, s=area_of(v))
    if style_map is not None:
        head(stn)
        for v in style_map[0]:
            if kind == "line":
                update((stn, str(v)), str(v), marker=style_map[1].get(v), dashes=style_map[2].get(v))
            else:
                update((stn, str(v)), str(v), marker=style_map[1][v])
    neutral = default_color if default_color is not None else ".2"
    handles, texts = [], []
    for key in keys:
        text, kw = attrs[key]
        if kw.get("title"):
            prim = Points([], [], legend_r=0)
        elif kind == "line":
            from _graphics import Line
            rgba = _rgb(kw.get("color", neutral))
            if alpha is not None:
                rgba = tuple(rgba[:3]) + (alpha,)
            w = kw.get("s", area)
            m = kw.get("marker", marker)
            prim = Line([], [], color=to_hex(rgba, keep_alpha=True) if len(rgba) == 4 and rgba[3] < 1 else to_hex(rgba),
                        thickness=w * 100 / 72, **({"marker": m, "markersize": plt.rcParams["lines.markersize"] * 100 / 72 / 2}
                                                   if m not in (None, "", "None") else {}))
            dash = _dash_css(kw.get("dashes"), w)
            if dash:
                prim.options["dash"] = dash
        else:
            spec = kw.get("color", neutral)
            r = _math.sqrt(kw.get("s", area)) * (100 / 72) / 2
            m = kw.get("marker", marker or "o")

            def hexa(c):
                # (alpha= replaces a color's own alpha, as matplotlib's; a color with its alpha below 1 keeps it)
                c = tuple(c[:3]) + (alpha,) if alpha is not None else tuple(c)
                return to_hex(c, keep_alpha=True) if len(c) == 4 and c[3] < 1 else to_hex(c)
            none = isinstance(spec, str) and spec.lower() == "none"
            face = "none" if none else hexa(_rgb(spec))
            # (the marker's edge: edgecolor= as given, 'face' the face's color, as matplotlib's Line2D marker; a
            # line-art marker drawn in it, its face color otherwise)
            if isinstance(edge, str) and edge == "face":
                rim = face
            elif edge is None or (isinstance(edge, str) and edge.lower() == "none"):
                rim = None
            else:
                rim = hexa(_rgb(edge))
            if _unfilled(m):
                face, rim = (rim if rim not in (None, "none") else face), None
            prim = Points([], [], marker=m, size=r, legend_r=r, color=face, edgecolor=rim, linewidth=lw)
        handles.append(_Handle(prim))
        texts.append(text)
    return handles, texts, title


def _unique_markers(n):
    """seaborn's style markers for n levels (utils.unique_markers): its nine, then regular polygons and stars of more
    and more sides"""
    out = ["o", "X", (4, 0, 45), "P", (4, 0, 0), (4, 1, 0), "^", (4, 1, 45), "v"]
    s = 5
    while len(out) < n:
        a = 360 / (s + 1) / 2
        out.extend([(s + 1, 1, a), (s + 1, 0, a), (s, 1, 0), (s, 0, 0)])
        s += 1
    return out[:n]


def _style_mapping(values, markers=True, order=None):
    """(levels, {level: marker}) for a style variable, as seaborn's StyleMapping for scatter plots: its levels in
    order, each a marker of seaborn's (markers=True), of a list in that order, or of a dict; filled and line art
    markers not mixed"""
    from matplotlib.pyplot import _unfilled
    levels = _cat_levels([v for v in values if not _missing_value(v)], order)
    if markers is True:
        look = dict(zip(levels, _unique_markers(len(levels))))
    elif isinstance(markers, dict):
        missing = _builtins.set(levels) - _builtins.set(markers)
        if missing:
            raise ValueError("These `markers` levels are missing values: %s" % (missing,))
        look = dict(markers)
    elif isinstance(markers, (list, tuple, str)):
        given = _list_length(levels, list(markers), "markers")
        if not given:
            raise KeyError("marker")  # (none to cycle, as seaborn's lookup finds none)
        look = dict(zip(levels, given))
    elif markers:
        raise ValueError("This `markers` argument was not understood: %s" % (markers,))
    else:
        raise _unsupported("scatterplot(style=..., markers=False)")
    for v in levels:
        _check_marker(look[v])
    filled = [not _unfilled(look[v]) for v in levels]
    if any(filled) and not all(filled):
        raise ValueError("Filled and line art markers cannot be mixed")
    return levels, look


_MARKER_NAMES = frozenset(["", " ", "*", "+", ",", ".", "1", "2", "3", "4", "8", "<", ">", "D", "H", "None", "P", "X",
                           "^", "_", "d", "h", "none", "o", "p", "s", "v", "x", "|"])


def _check_marker(m):
    """a marker matplotlib's MarkerStyle takes (a name, a code 0 to 11, a mathtext string, a (sides, style, angle)
    tuple, or vertices), else its ValueError"""
    if isinstance(m, str) and (m in _MARKER_NAMES or (len(m) > 1 and m.startswith("$") and m.endswith("$"))):
        return
    if isinstance(m, int) and not isinstance(m, bool) and 0 <= m <= 11:
        return
    if isinstance(m, tuple) and len(m) in (2, 3) and all(_is_number(e) for e in m) and m[1] in (0, 1, 2):
        return
    if isinstance(m, (list, tuple)) and len(m) > 0 and all(isinstance(v, (list, tuple)) and len(v) == 2 for v in m):
        return
    raise ValueError("Unrecognized marker style %r" % (m,))


def scatterplot(data=None, *, x=None, y=None, hue=None, size=None, style=None, palette=None, hue_order=None,
                hue_norm=None, sizes=None, size_order=None, size_norm=None, markers=True, style_order=None,
                legend="auto", ax=None, **kwargs):
    """y against x as points, as seaborn's scatterplot: one color per hue level (the color cycle, or a palette), or,
    for a numeric hue, a color along seaborn's cubehelix colormap; a marker area per size level (sizes, size_norm)
    and a marker per style level (markers); white edges on filled markers; strings on an axis as categories, at 0,
    1, ... in the order they come. Returns the Axes."""
    ax = _ax(ax)
    empty = lambda v: v is not None and not isinstance(v, str) and hasattr(v, "__len__") and len(v) == 0
    # (an empty vector: the variable left out, as seaborn leaves it)
    hue, size, style = (None if empty(v) else v for v in (hue, size, style))
    (xs, ys, hs, ss, sts), (xn, yn, hn, sn, stn) = _variables(data, x=x, y=y, hue=hue, size=size, style=style)
    _palette_without_hue(hs, palette)
    if xs is None and ys is None:
        raise _unsupported("scatterplot(data) without x= and y=")
    if xs is None:
        xs = list(range(len(ys)))
    if ys is None:
        ys = list(range(len(xs)))
    _same_length(xs, ys, hs, ss, sts)
    xcat, ycat = _categories(xs), _categories(ys)
    # (a row missing any variable it has is not drawn, as seaborn drops it)
    rows = [i for i in range(len(xs)) if not _missing_value(xs[i]) and not _missing_value(ys[i])
            and all(v is None or not _missing_value(v[i]) for v in (hs, ss, sts))]
    if not rows:
        # (nothing to draw: seaborn draws nothing, no labels or legend either. With no data at all the Axes are as
        # they were; with data all missing, seaborn's default color was asked of a scatter of NaN first, which took
        # the cycle's color and left the Axes autoscaled to nothing, as matplotlib's: -0.055 to 0.055)
        if len(xs):
            if hs is None and kwargs.get("color") is None and kwargs.get("c") is None:
                ax._color(None, True)
            for a in ("x", "y"):
                ax._opts[a + "autoscale_empty"] = True
        return ax
    if ss is not None and any(_missing_value(v) for v in ss) and all(
            _is_number(v) and not isinstance(v, bool) for v in ss if not _missing_value(v)):
        # (a numeric size with missing values is pandas' float column: its levels 1.0, 3.0, as seaborn's legend)
        ss = [v if _missing_value(v) else float(v) for v in ss]
    px = [xcat.index(xs[i]) if xcat else float(xs[i]) for i in rows]
    py = [ycat.index(ys[i]) if ycat else float(ys[i]) for i in rows]
    kw = dict(kwargs)
    s = kw.pop("s", None)
    s_list = s is not None and not isinstance(s, str) and hasattr(s, "__len__")
    # (a legend entry's area where no size level gives one: s as given, else matplotlib's default marker's)
    entry_area = float(s) if s is not None and not s_list else plt.rcParams["lines.markersize"] ** 2
    size_cats = _cat_order(data, size) if size_order is None else None
    size_map = _size_mapping(ss, sizes, size_order if size_order is not None else size_cats, size_norm,
                             categorical=size_cats is not None and _is_categorical(data, size)) \
        if ss is not None else None
    style_map = _style_mapping(sts, markers, style_order if style_order is not None else _cat_order(data, style)) \
        if sts is not None else None
    if size_map is not None:
        # (each point's area its size level's, as seaborn sets the collection's sizes, whatever s was)
        s, s_list = [size_map[3](ss[i]) for i in rows], True
    if s_list:
        area = float(np.percentile(np.asarray(s, dtype=float), 10)) if len(s) else 0.0
    else:
        area = float(s) if s is not None else plt.rcParams["lines.markersize"] ** 2
    lw = kw.pop("linewidth", kw.pop("linewidths", kw.pop("lw", None)))
    if lw is None:
        # (seaborn's: 0.08 times the root of the markers' area, of their 10th percentile for sizes given per point)
        lw = 0.08 * _math.sqrt(area)
    marker = kw.pop("marker", None)
    if marker is None and style_map is not None:
        marker = style_map[1][style_map[0][0]]  # (the first style level's, as seaborn's representative marker)
    # (white edges only on a filled marker, as seaborn's, which takes the marker as "o" when not given (the points
    # are drawn with rcParams["scatter.marker"]): a marker of lines takes its face color, matplotlib's own default,
    # with no warning; an edge color given is passed on as given)
    from matplotlib.pyplot import _unfilled
    ec = kw.pop("edgecolor", kw.pop("edgecolors", kw.pop("ec", None if _unfilled(marker or "o") else "w")))
    alpha = kw.pop("alpha", None)
    label_given = "label" in kw
    label = kw.pop("label", None)
    color = kw.pop("color", None)
    c = kw.pop("c", None)
    if isinstance(c, str) and color is None:
        color, c = c, None
    if kw:
        raise _unsupported("scatterplot(%s=...)" % sorted(kw)[0])
    sz = list(s) if s_list else area
    from matplotlib.colors import to_hex
    col = None

    def hexa(col):
        # (a color with its alpha when it has one below 1, as a dict palette's RGBA colors keep theirs)
        return to_hex(col, keep_alpha=True) if len(col) == 4 and col[3] < 1 else to_hex(col)
    look = None
    if hs is not None:
        levels, look, numeric, hue_color = _hue_mapping(
            hs, palette, hue_order if hue_order is not None else _known_order(data, hue), hue_norm)
        key = (lambda v: float(v) if isinstance(v, float) else v) if numeric else (lambda v: v)
        # (a value hue_order leaves out is drawn as seaborn draws it: in (0, 0, 0, 0), no face, its edge still drawn;
        # alpha= replaces that color's alpha as any other's, as matplotlib's, so then it is black)
        left_out = "none" if alpha is None else "#000000"
        cols = [hexa(look[key(hs[i])]) if key(hs[i]) in look else left_out for i in rows]
        drawn = ax.scatter(px, py, s=sz, c=cols, marker=marker, alpha=alpha, edgecolors=ec, linewidths=lw, label=label)
    elif c is not None and color is None:
        # (colors or values per point, passed to matplotlib as seaborn passes them)
        drawn = ax.scatter(px, py, s=sz, c=c, marker=marker, alpha=alpha, edgecolors=ec, linewidths=lw, label=label)
    else:
        col = _rgb(color) if color is not None else _rgb(ax._color(None, True))
        drawn = ax.scatter(px, py, s=sz, color=col, marker=marker, alpha=alpha, edgecolors=ec, linewidths=lw,
                           label=label)
    if style_map is not None:
        # (each point's marker its style level's, as seaborn sets the collection's paths; of the points drawn: a
        # point whose c= value isn't a number is masked, not drawn, its marker with it)
        marks = [style_map[1][sts[i]] for i in rows]
        if c is not None and color is None and hs is None and not isinstance(c, str) and len(c) == len(rows) \
                and len(drawn._prim.xs) < len(rows):
            try:
                ok = [_math.isfinite(float(v)) for v in c]
            except (TypeError, ValueError):
                ok = None
            if ok is not None and sum(ok) == len(drawn._prim.xs):
                marks = [m for m, keep in zip(marks, ok) if keep]
        drawn._prim.options["markers"] = marks
    for cats, ticks in ((xcat, ax.set_xticks), (ycat, ax.set_yticks)):
        if cats:
            ticks(list(range(len(cats))), [str(v) for v in cats])
    if xn:
        ax.set_xlabel(xn)
    if yn:
        ax.set_ylabel(yn)
    if legend and isinstance(legend, str) and legend not in ("auto", "brief", "full"):
        raise ValueError("`legend` must be 'auto', 'brief', 'full', or a boolean.")
    if legend and (size_map is not None or style_map is not None):
        hue_entries = None
        if look is not None:
            hue_entries = _hue_legend_entries(hs, levels, look, numeric, hue_color, legend)
        default_color = None if look is not None else (color if color is not None else col)
        if c is not None and not isinstance(c, str):
            # (seaborn's legend markers take c= as their color, which a sequence isn't: matplotlib's error)
            raise ValueError("%r is not a valid value for color: supported inputs are (r, g, b) and (r, g, b, a) 0-1 "
                             "float tuples; '#rrggbb', '#rrggbbaa', '#rgb', '#rgba' strings; named color strings; "
                             "string reprs of 0-1 floats for grayscale values; 'C0', 'C1', ... strings for colors of "
                             "the color cycle; and pairs combining one of the above with an alpha value"
                             % (c.tolist() if hasattr(c, "tolist") else c,))
        _relational_legend(ax, legend, (hn, hue_entries), (sn, ss, size_map), (stn, style_map), default_color, alpha,
                           entry_area, marker, ec, lw, label_given, s_list and size_map is None)
        return ax
    if look is not None and legend:
        # (an entry per level, titled with the hue variable's name; a numeric hue's "brief" legend, as "auto" makes
        # it for more than six levels, MaxNLocator's ticks over the levels' range instead, seaborn's rule)
        entries = _hue_legend_entries(hs, levels, look, numeric, hue_color, legend)
        texts, colors = [t for t, _ in entries], [c for _, c in entries]
        # (one entry per label, where it first comes, in the color of the last with it, as seaborn's legend data
        # keyed by the label: an integer variable's truncated ticks repeat, as may a level hue_order lists twice)
        by_label = {}
        for t, col in zip(texts, colors):
            by_label[t] = col
        texts, colors = list(by_label), list(by_label.values())
        if texts:
            # (seaborn's legend markers take the plot's keywords: a label among them, or sizes per point, raise there)
            if label_given:
                raise TypeError("seaborn.utils._scatter_legend_artist() got multiple values for keyword argument "
                                "'label'")
            if s_list:
                raise TypeError("only 0-dimensional arrays can be converted to Python scalars")
            from _graphics import Points
            r = _math.sqrt(area) * (100 / 72) / 2
            # (each marker's alpha: alpha= if given, else its color's own)
            handles = [_Handle(Points([], [], marker=marker or "o", size=r,
                                      color=hexa(tuple(col[:3]) + (alpha,) if alpha is not None else col),
                                      edgecolor=to_hex(_rgb(ec)) if ec not in (None, "none", "face") else None))
                       for col in colors]
            # (artists of the Axes, as seaborn's, and the legend of every labelled artist, an earlier one's too)
            _on_axes(ax, handles, texts)
            ax.legend(loc=plt.rcParams["legend.loc"], **({"title": hn} if hn else {}))
    return ax


def relplot(data=None, *, x=None, y=None, hue=None, size=None, style=None, units=None, weights=None, row=None,
            col=None, col_wrap=None, row_order=None, col_order=None, palette=None, hue_order=None, hue_norm=None,
            sizes=None, size_order=None, size_norm=None, markers=None, dashes=None, style_order=None, legend="auto",
            kind="scatter", height=5, aspect=1, facet_kws=None, **kwargs):
    """seaborn's figure-level relational plot: a FacetGrid (a facet per level of row and col, col_wrap columns),
    each facet a scatterplot (kind="scatter") or lineplot (kind="line") of its rows, with hue, size and style
    mapped once over all the data, so every facet draws a level alike; the axis labels on the outer Axes, each
    facet titled, and one legend outside the grid on the right. Returns the FacetGrid."""
    import warnings
    if kind == "scatter":
        func = scatterplot
        markers = True if markers is None else markers
    elif kind == "line":
        func = lineplot
        dashes = True if dashes is None else dashes
    else:
        raise ValueError("Plot kind %s not recognized" % kind)
    if "ax" in kwargs:
        warnings.warn("relplot is a figure-level function and does not accept the `ax` parameter. You may wish to try "
                      "%splot" % kind, UserWarning, stacklevel=2)
        kwargs.pop("ax")
    if kind == "scatter":
        if units is not None:
            warnings.warn("The `units` parameter has no effect with kind='scatter'.", stacklevel=2)
        if weights is not None:
            warnings.warn("The `weights` parameter has no effect with kind='scatter'.", stacklevel=2)
    if not _is_frame(data):
        raise _unsupported("relplot without a DataFrame as data=")
    if legend and isinstance(legend, str) and legend not in ("auto", "brief", "full"):
        raise ValueError("`legend` must be 'auto', 'brief', 'full', or a boolean.")
    (hs, ss, sts), (hn, sn, stn) = _variables(data, hue=hue, size=size, style=style)
    plot_kws = {}
    hue_map = size_map = style_map = None
    if hs is not None:
        hue_map = _hue_mapping(hs, palette, hue_order if hue_order is not None else _known_order(data, hue), hue_norm)
        # (each level's color, as seaborn passes its lookup table: the same in every facet)
        plot_kws.update(palette=dict(hue_map[1]), hue_order=list(hue_map[0]))
    if ss is not None:
        size_map = _size_mapping(ss, sizes, size_order if size_order is not None else _known_order(data, size),
                                 size_norm, default=None if kind == "scatter" else
                                 tuple(v * plt.rcParams["lines.linewidth"] for v in (0.5, 2)))
        plot_kws.update(sizes=dict(size_map[1]), size_order=list(size_map[0]), size_norm=size_map[4])
    if sts is not None and kind == "scatter":
        style_map = _style_mapping(sts, markers, style_order if style_order is not None else _known_order(data, style))
        plot_kws.update(markers=dict(style_map[1]), style_order=list(style_map[0]))
    elif sts is not None:
        style_map = _line_style_mapping(sts, markers, dashes,
                                        style_order if style_order is not None else _known_order(data, style))
        plot_kws.update(markers=dict(style_map[1]) or None, dashes=dict(style_map[2]) or None,
                        style_order=list(style_map[0]))
    plot_kws.update(kwargs)
    facet_kws = {} if facet_kws is None else dict(facet_kws)
    g = FacetGrid(data, row=row, col=col, col_wrap=col_wrap, row_order=row_order, col_order=col_order,
                  height=height, aspect=aspect, dropna=False, **facet_kws)
    for ax, r, c, keep in g._facets():
        func(data=data.iloc[keep], x=x, y=y, hue=hue, size=size, style=style, legend=False, ax=ax, **plot_kws)
    (xs, ys), (xn, yn) = _variables(data, x=x, y=y)
    g.set_axis_labels(xn or "", yn or "")
    if legend and (hue_map is not None or size_map is not None or style_map is not None):
        # (the entries of the data's mappings, with only the keywords given (color, alpha, s, marker, edges): an
        # entry not of a hue level dark gray unless color= says otherwise)
        hue_entries = None
        if hue_map is not None:
            hue_entries = _hue_legend_entries(hs, hue_map[0], hue_map[1], hue_map[2], hue_map[3], legend)
        color = kwargs.get("color", kwargs.get("c"))
        if kind == "scatter":
            s = kwargs.get("s")
            area = float(s) if s is not None and not hasattr(s, "__len__") else plt.rcParams["lines.markersize"] ** 2
        else:
            area = float(kwargs.get("linewidth", kwargs.get("lw", plt.rcParams["lines.linewidth"])))
        handles, texts, title = _relational_entries(
            legend, (hn, hue_entries), (sn, ss, size_map), (stn, style_map), color if isinstance(color, str) or
            isinstance(color, tuple) else None, kwargs.get("alpha"), area, kwargs.get("marker", kwargs.get("m")),
            kwargs.get("edgecolor", kwargs.get("ec")), kwargs.get("linewidth", kwargs.get("lw", 0)), kind=kind)
        handles = _on_axes(g.axes.flat[0], handles, texts)
        if handles:
            data_ = {(i, t): h for i, (t, h) in enumerate(zip(texts, handles))}
            g._legend_data = data_
            g.add_legend(legend_data=data_, label_order=list(data_), title=title, adjust_subtitles=True)
    return g


# ---------------------------------------------------------------- example datasets

_DATASET_SOURCE = "https://raw.githubusercontent.com/mwaskom/seaborn-data/master"


def load_dataset(name, cache=True, data_home=None, **kws):
    """One of seaborn's example datasets ("tips", "titanic", "mpg", ...) as a DataFrame, read as seaborn reads it:
    from seaborn's data repository online, <name>.csv. Sagebrush's Python reaches the network only through the
    folder's data snapshot (urllib.request), so a dataset that isn't in it raises URLError saying the download
    couldn't be made. seaborn also makes some columns ordered categoricals (tips' day, for one); here the columns
    stay strings, and barplot and scatterplot take seaborn's ordered levels for tips, titanic, diamonds and exercise
    when given the frame returned."""
    if _is_frame(name):
        raise TypeError("This function accepts only strings (the name of an example dataset). You passed a pandas "
                        "DataFrame. If you have your own dataset, it is not necessary to use this function before "
                        "plotting.")
    import io
    import pandas as pd
    from urllib.request import urlopen
    from urllib.error import URLError
    url = "%s/%s.csv" % (_DATASET_SOURCE, name)
    try:
        with urlopen(url) as r:
            text = r.read().decode("utf-8")
    except URLError as e:
        raise URLError("seaborn's example dataset %r is downloaded from %s, which Sagebrush can't do here (%s)"
                       % (name, url, getattr(e, "reason", e))) from None
    df = pd.read_csv(io.StringIO(text), **kws)
    if len(df) and all(_missing_value(v) for v in df.iloc[-1].tolist()):  # (a last row of nothing, dropped)
        df = df.iloc[:-1]
    orders = _DATASET_ORDERS.get(name)
    if orders:
        import weakref
        _LOADED.append((weakref.ref(df), orders))
        del _LOADED[:-16]
    return df


# (the ordered levels seaborn's load_dataset gives some datasets' columns, as ordered categoricals there: used here
# as those columns' order when the frame returned is plotted)
_DATASET_ORDERS = {
    "tips": {"day": ["Thur", "Fri", "Sat", "Sun"], "sex": ["Male", "Female"], "time": ["Lunch", "Dinner"],
             "smoker": ["Yes", "No"]},
    "exercise": {"time": ["1 min", "15 min", "30 min"], "kind": ["rest", "walking", "running"],
                 "diet": ["no fat", "low fat"]},
    "titanic": {"class": ["First", "Second", "Third"], "deck": list("ABCDEFG")},
    "diamonds": {"color": list("DEFGHIJ"), "clarity": ["IF", "VVS1", "VVS2", "VS1", "VS2", "SI1", "SI2", "I1"],
                 "cut": ["Ideal", "Premium", "Very Good", "Good", "Fair"]},
}
_LOADED = []


def _known_order(data, key):
    """The ordered levels of column key of a frame load_dataset returned, or None."""
    if not isinstance(key, str) or data is None:
        return None
    for ref, orders in _LOADED:
        if ref() is data:
            return orders.get(key)
    return None


def get_dataset_names():
    """The names of seaborn's example datasets: seaborn reads them from its data repository's page online, which
    Sagebrush can't download here."""
    from urllib.error import URLError
    raise URLError("seaborn's dataset names are read from https://github.com/mwaskom/seaborn-data, which "
                   "Sagebrush can't download here")


# ---------------------------------------------------------------- heatmap

def _heat_table(cmap):
    """A colormap given to heatmap as a table of RGB colors: a matplotlib colormap's name (or name_r), seaborn's
    rocket or icefire, a "ch:" cubehelix, a list of colors, or a matplotlib.colors colormap."""
    if isinstance(cmap, (list, tuple)):
        return [tuple(_rgb(c)) for c in cmap]
    if isinstance(cmap, str) and (cmap in ("hls", "husl") or cmap.startswith(("light:", "dark:", "blend:"))):
        # (seaborn's heatmap takes a colormap's name, not these palette strings: matplotlib's KeyError)
        raise KeyError("%r is not a valid value for colormap." % (cmap,))
    if isinstance(cmap, str) or (hasattr(cmap, "N") and callable(cmap)):
        return _continuous(cmap).table
    raise ValueError("cmap=%r is not a colormap Sagebrush's seaborn can draw" % (cmap,))


def _luminance(c):
    """The relative luminance of an RGB color (WCAG's, as seaborn's relative_luminance)."""
    lin = [v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4 for v in c[:3]]
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]


def _ticks_every(n, length_in, fontsize):
    """seaborn's automatic tick labels: every k-th, so that they fit at one font height each."""
    most = int(length_in // (fontsize / 72))
    if most < 1:
        return 0
    return n // most + 1


class _HeatMappable:
    """What heatmap's colorbar reads: its colormap and range."""

    def __init__(self, tab, vmin, vmax, ax):
        from matplotlib.colors import ListedColormap, to_hex
        self.cmap = ListedColormap([to_hex(c) for c in tab])
        self._clim, self._ax = (vmin, vmax), ax

    def get_clim(self):
        return self._clim

    def get_cmap(self):
        return self.cmap


def heatmap(data, *, vmin=None, vmax=None, cmap=None, center=None, robust=False, annot=None, fmt=".2g",
            annot_kws=None, linewidths=0, linecolor="white", cbar=True, cbar_kws=None, cbar_ax=None, square=False,
            xticklabels="auto", yticklabels="auto", mask=None, ax=None, **kwargs):
    """A matrix as a grid of colored cells, as seaborn's heatmap: row i, column j is the cell from (j, i) to
    (j + 1, i + 1), the first row at the top; the colors span vmin to vmax (the data's range unless given, or its 2nd
    to 98th percentiles with robust=True), seaborn's rocket colormap unless given (icefire with center=); center= sets
    the color in the middle; annot=True writes each value (with fmt) in a color that stands out from its cell's; a
    colorbar beside it. Returns the Axes."""
    if kwargs:
        raise _unsupported("heatmap(%s=...)" % sorted(kwargs)[0])
    if _is_frame(data):
        rows = [str(v) for v in list(data.index)]
        cols = [str(v) for v in list(data.columns)]
        raw = np.asarray(data.to_numpy())
        values = np.asarray(raw, dtype=float)
        rname = getattr(data.index, "name", None)
        cname = getattr(data.columns, "name", None)
    else:
        raw = np.asarray(data)
        values = np.asarray(raw, dtype=float)
        if values.ndim != 2:
            raise ValueError("Must pass 2-d input. shape=%s" % (values.shape,))
        rows = [str(i) for i in range(values.shape[0])]
        cols = [str(j) for j in range(values.shape[1])]
        rname = cname = None
    nr, nc = values.shape
    hidden = np.isnan(values)
    if mask is not None:
        m = np.asarray(mask.to_numpy() if _is_frame(mask) else mask, dtype=bool)
        if m.shape != values.shape:
            raise ValueError("Mask must have the same shape as data.")
        hidden = hidden | m
    shown = values[~hidden]
    if vmin is None:
        vmin = float(np.percentile(shown, 2)) if robust and shown.size else float(shown.min()) if shown.size else 0.0
    if vmax is None:
        vmax = float(np.percentile(shown, 98)) if robust and shown.size else float(shown.max()) if shown.size else 1.0
    vmin, vmax = float(vmin), float(vmax)
    if cmap is None:
        tab = _seaborn_cmap("icefire" if center is not None else "rocket")
    else:
        tab = _heat_table(cmap)
    if center is not None:
        # (as seaborn: the part of the colormap from center - r to center + r, r the larger distance from center to
        # vmin or vmax, resampled to 256 colors, so that center has the colormap's middle color)
        base = _Cmap(tab)
        r = max(vmax - center, center - vmin)
        lo, hi = center - r, center + r
        # (no range at all, every value the center: matplotlib's Normalize maps both ends to 0)
        cmin, cmax = ((vmin - lo) / (hi - lo), (vmax - lo) / (hi - lo)) if hi > lo else (0.0, 0.0)
        tab = [base(t) for t in np.linspace(cmin, cmax, 256).tolist()]
    cm = _Cmap(tab)
    ax = _ax(ax)
    from matplotlib.colors import to_hex
    span = vmax - vmin
    rects, colors, texts = [], [], []
    for i in range(nr):
        for j in range(nc):
            if hidden[i, j]:
                continue
            v = float(values[i, j])
            c = cm((v - vmin) / span if span else 0.0)
            rects.append((j, i, 1, 1))
            colors.append(to_hex(c))
            texts.append((j + 0.5, i + 0.5, c, i, j))
    from _graphics import Rects
    edge = to_hex(_rgb(linecolor)) if linewidths else None
    # (the cells' edges linewidths points wide, as matplotlib's QuadMesh draws them; none at 0)
    ax._add(Rects(rects, colors=colors, color=colors[0] if colors else None, edgecolor=edge,
                  linewidth=float(linewidths) if linewidths else None))
    ax.set_xlim(0, nc)
    ax.set_ylim(nr, 0)
    if annot is not None and annot is not False:
        # (the values as given, integers kept integers, so a "d" format writes them, as seaborn's)
        labels = raw if annot is True else np.asarray(annot.to_numpy() if _is_frame(annot) else annot)
        if labels.shape != values.shape:
            raise ValueError("`data` and `annot` must have same shape.")
        kws = dict(annot_kws or {})
        for x, y, c, i, j in texts:
            val = labels[i, j]
            val = val.item() if hasattr(val, "item") else val
            col = kws.get("color", ".15" if _luminance(c) > 0.408 else "w")
            ax.text(x, y, ("{:" + fmt + "}").format(val), color=col, ha="center", va="center",
                    fontsize=kws.get("fontsize", kws.get("size", 10)))
    # (tick labels: every one, every k-th to fit (auto), none (False), every k-th (an int), or the given list)
    fig = getattr(ax, "figure", None)
    try:
        fw, fh = (float(v) for v in fig.get_size_inches())
    except AttributeError:
        fw, fh = (float(v) for v in plt.rcParams["figure.figsize"])
    box = ax.get_position()
    for axis, labels, given, n, length in (("x", cols, xticklabels, nc, fw * (box.x1 - box.x0)),
                                           ("y", rows, yticklabels, nr, fh * (box.y1 - box.y0))):
        if given is True:
            every = 1
        elif given is False:
            every = 0
        elif isinstance(given, int):
            every = given
        elif isinstance(given, str) and given == "auto":
            every = _ticks_every(n, length, 10)
        else:
            # (the labels given: one per row or column from the first, as many as there are, as seaborn's)
            labels, every = [str(s) for s in given], 1
            n = len(labels)
        pos = [k + 0.5 for k in range(0, n, every)] if every else []
        labs = labels[::every] if every else []
        if axis == "x":
            ax.set_xticks(pos, labs)
        else:
            ax.set_yticks(pos, labs)
    if cname is not None:
        ax.set_xlabel(str(cname))
    if rname is not None:
        ax.set_ylabel(str(rname))
    if square:
        ax.set_aspect("equal")
    if cbar:
        art = _HeatMappable(tab, vmin, vmax, ax)
        (fig if fig is not None else plt.gcf()).colorbar(art, cax=cbar_ax, ax=None if cbar_ax is not None else ax,
                                                          **(cbar_kws or {}))
    return ax


# (a FacetGrid's or JointGrid's missing public attribute says it is not in Sagebrush yet; a name the module lacks keeps
# its own NotImplementedError above, naming what is)
try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
