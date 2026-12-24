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
                               "jointplot, heatmap, load_dataset, get_dataset_names)" % name)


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
    a = _values(data, x)
    return a[np.isfinite(a)]


def _values(data, x):
    """_vector's values before its missing ones are left out."""
    if x is None:
        v = data
    elif data is None:
        v = x
    elif isinstance(x, str) or (isinstance(x, (int, np.integer)) and not isinstance(x, bool) and _is_frame(data)
                                and x in data.columns):
        # (a frame's column by its name, an integer one too, as a pandas column can be named)
        v = data[x]
    else:
        v = x
    return np.asarray(v, dtype=float).ravel()


def _weighted(data, x, weights):
    """histplot's x values and weights, as seaborn pairs them in a frame: weights a column of data by its key or a
    vector; two Series by their labels (a label one lacks missing), else by position, of the same length."""
    if x is None:
        raise ValueError("The following variable cannot be assigned with wide-form data: `weights`")
    xo = data[x] if data is not None and (isinstance(x, str) or _is_key(data, x)) else x
    if isinstance(weights, str) or (data is not None and _is_key(data, weights)):
        if data is None:
            raise ValueError("Could not interpret value `%s` for `weights`. Value is a string, but `data` was not "
                             "passed." % weights)
        if not _is_key(data, weights):
            raise ValueError("Could not interpret value `%s` for `weights`. An entry with this name does not appear in "
                             "`data`." % weights)
        wo = data[weights]
    else:
        wo = weights
    if np.ndim(wo) > 1:
        raise ValueError("Per-column arrays must each be 1-dimensional")
    wa = np.asarray(wo)
    if wa.dtype.kind == "O":
        # (a list holding None: missing, as in pandas' float column)
        wa = np.asarray([np.nan if e is None else e for e in wa.tolist()])
    if wa.dtype.kind in "USO":
        raise TypeError("unsupported operand type(s) for +: 'int' and 'str'")
    v = np.asarray(xo, dtype=float).ravel()
    if _is_series(xo) and _is_series(wo) and list(xo.index) != list(wo.index):
        xl, wl = list(xo.index), list(wo.index)
        if len(_builtins.set(xl)) < len(xl) or len(_builtins.set(wl)) < len(wl):
            raise ValueError("cannot reindex on an axis with duplicate labels")
        at = {k: i for i, k in enumerate(wl)}
        if all(k in at for k in xl):
            # (every label found: pandas' reindex keeps the weights' dtype, int64 exact)
            return v, wa[np.array([at[k] for k in xl], dtype=int)]
        wv = wa.tolist()
        return v, np.array([float(wv[at[k]]) if k in at else np.nan for k in xl])
    if v.size != wa.size:
        raise ValueError("All arrays must be of the same length")
    return v, wa


def _is_key(data, k):
    # (k names an entry of data: a frame's column or a dict's key)
    if not (isinstance(data, dict) or _is_frame(data)):
        return False
    try:
        return k in (data.columns if _is_frame(data) else data)
    except TypeError:  # (an unhashable value, a vector rather than a key)
        return False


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
    # (no values: NumPy's range 0 to 1, one bin for "auto", as seaborn's histogram of an empty or all-NaN column)
    if x.size == 0 and binrange is None:
        if isinstance(bins, str) and bins == "auto" and binwidth is None and not discrete:
            return np.array([0.0, 1.0])
        lo, hi = 0.0, 1.0
    else:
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


def _hist(x, edges, stat, weights=None, cumulative=False, uniform=False, wnorm=1.0):
    # (seaborn hands NumPy a number of bins and their range for bins given as a number or a rule, else the edges)
    if uniform:
        counts = np.histogram(x, bins=edges.size - 1, range=(float(edges[0]), float(edges[-1])), weights=weights)[0]
    else:
        counts = np.histogram(x, bins=edges, weights=weights)[0]
    counts = counts.astype(float)
    widths = np.diff(edges)
    # (seaborn normalizes by the values the bins count: those outside a binrange or explicit bins are left out; none
    # counted, or weights cancelling, NaN or infinite as NumPy divides)
    n = counts.sum()
    if stat == "count":
        h = counts
    elif stat == "frequency":
        h = counts / widths
    elif stat in ("probability", "proportion"):
        h = counts / n
    elif stat == "percent":
        h = counts / n * 100
    elif stat == "density":
        h = counts / widths / n  # (NumPy's density=True, in its order)
    else:
        raise ValueError("stat must be one of count, frequency, probability, proportion, percent, density")
    if cumulative:
        # (seaborn's running total after the normalization: of the bars' areas for density and frequency; a NaN bar
        # stays NaN and is skipped, as pandas' cumsum)
        a = h * widths if stat in ("density", "frequency") else h
        gap = np.isnan(a)
        h = np.cumsum(np.where(gap, 0.0, a))
        h[gap] = np.nan
    if stat != "count":
        # (common_norm: seaborn scales each group by its share of the weights, here the total over itself: NaN
        # when the weights cancel or are infinite)
        h = h * wnorm
    return h, widths


def _singular(x):
    # (seaborn skips the density of fewer than two values or of values with no variance)
    return x.size < 2 or _math.isclose(float(np.var(x)), 0.0)


_SINGULAR = "Dataset has 0 variance; skipping density estimate. Pass `warn_singular=False` to disable this warning."


def _kde_support(x, bw, gridsize=200, cut=3, clip=None):
    """seaborn's KDE grid: gridsize points from cut bandwidths below x's least to cut above its greatest, within clip."""
    lo, hi = float(x.min()) - bw * cut, float(x.max()) + bw * cut
    if clip is not None:
        lo, hi = max(lo, clip[0] if clip[0] is not None else -np.inf), min(hi, clip[1] if clip[1] is not None else np.inf)
    return np.linspace(lo, hi, gridsize)


def _kde_bandwidth(x, bw_method=None, bw_adjust=1.0):
    """The bandwidth seaborn's KDE gives x: scipy.stats.gaussian_kde's factor for bw_method ("scott", the default:
    n ** (-1/5); "silverman": (3n/4) ** (-1/5); a number: itself) times bw_adjust, times x's standard deviation."""
    n = x.size
    if bw_method is None or (isinstance(bw_method, str) and bw_method == "scott"):
        factor = n ** (-1.0 / 5.0)
    elif isinstance(bw_method, str) and bw_method == "silverman":
        factor = (n * 3.0 / 4.0) ** (-1.0 / 5.0)
    elif _is_number(bw_method) and not isinstance(bw_method, bool):
        factor = float(bw_method)
    elif callable(bw_method):
        raise NotImplementedError("bw_method as a function: Sagebrush's seaborn takes 'scott', 'silverman' or a number")
    else:
        raise ValueError("`bw_method` should be 'scott', 'silverman', a scalar or a callable.")
    return float(np.std(x, ddof=1)) * factor * bw_adjust


def _kde(x, gridsize=200, cut=3, bw_adjust=1.0, clip=None, bw_method=None, support=None):
    """seaborn's KDE: scipy.stats.gaussian_kde (bandwidth as _kde_bandwidth), on gridsize points reaching cut
    bandwidths past the data, or on a support given (seaborn's common_grid): (support, density)."""
    n = x.size
    bw = _kde_bandwidth(x, bw_method, bw_adjust)
    if support is None:
        support = _kde_support(x, bw, gridsize, cut, clip)
    if bw == 0:
        return support, np.zeros(len(support))
    z = (support[:, None] - x[None, :]) / bw
    density = np.exp(-0.5 * z * z).sum(axis=1) / (n * bw * _math.sqrt(2 * _math.pi))
    return support, density


# ---------------------------------------------------------------- distributions

def histplot(data=None, *, x=None, y=None, hue=None, weights=None, stat="count", bins="auto", binwidth=None,
             binrange=None, discrete=None, cumulative=False, common_bins=True, common_norm=True, multiple="layer",
             element="bars", fill=True, shrink=1, kde=False, kde_kws=None, line_kws=None, thresh=0, pthresh=None,
             pmax=None, cbar=False, cbar_ax=None, cbar_kws=None, palette=None, hue_order=None, hue_norm=None,
             color=None, log_scale=None, legend=True, ax=None, **kwargs):
    for name, value in (("y", y), ("hue", hue), ("log_scale", log_scale)):
        if value is not None:
            raise _unsupported("histplot(%s=...)" % name)
    if element != "bars" or not fill or multiple != "layer":
        raise _unsupported("histplot's element, fill and multiple options")
    if kde and (weights is not None or cumulative):
        raise _unsupported("histplot(kde=True) with weights or cumulative")
    wnorm = 1.0
    if weights is None:
        v, wv = _vector(data, x), None
        empty = np.size(_values(data, x)) == 0
    else:
        v, wv = _weighted(data, x, weights)
        empty = v.size == 0
        # (seaborn leaves out the rows missing x or a weight)
        keep = np.isfinite(v) & (~np.isnan(wv) if wv.dtype.kind in "fc" else True)
        v, wv = v[keep], wv[keep]
        if common_norm:
            # (pandas' sum: exact for int64 weights, in the weights' own dtype for floats, float32 rounding)
            t = float(_builtins.sum(wv.tolist()) if wv.dtype.kind in "iu" else wv.sum())
            wnorm = 1.0 if t != 0 and _math.isfinite(t) else np.nan
    if ax is None:
        ax = plt.gca()
    color = _DEEP[0] if color is None else color
    if empty:
        # (no values: seaborn draws no bars)
        _labels(ax, _label(data, x), {"count": "Count", "frequency": "Frequency", "probability": "Probability",
                                      "proportion": "Proportion", "percent": "Percent", "density": "Density"}[stat])
        return ax
    if wv is not None and isinstance(bins, str) and bins == "auto" and binwidth is None and not discrete:
        import warnings
        warnings.warn("`bins` cannot be 'auto' when using weights. Setting `bins=10`, but you will likely want to "
                      "adjust.", UserWarning, stacklevel=2)
        bins = 10
    # (seaborn decides by bins alone: a binwidth or discrete bins with bins a rule go to NumPy as a count and range)
    uniform = isinstance(bins, str) or np.ndim(bins) == 0
    edges = _edges(v, bins, binwidth, binrange, bool(discrete))
    h, widths = _hist(v, edges, stat, wv, bool(cumulative), uniform, wnorm)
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
    """What displot returns: one Axes (row, col and hue facets are not in Sagebrush), its figure, and set()."""

    def __init__(self, fig, ax):
        self.figure = self.fig = fig
        self.ax = ax
        self.axes = np.array([[ax]], dtype=object)

    def set(self, **kw):
        for k, v in kw.items():
            getattr(self.ax, "set_" + k)(v)
        return self

    def set_axis_labels(self, x_var=None, y_var=None, **kw):
        _labels(self.ax, x_var, y_var)
        return self

    def set_titles(self, template=None, **kw):
        return self

    def savefig(self, *args, **kw):
        self.figure.savefig(*args, **kw)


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
    return FacetGrid(fig, ax)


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
        ax.set_ylim(*lim)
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
    for i, v in enumerate(groups):
        if v.size == 0:
            continue
        st = _box_stats(v, whis)
        a, b = i - width / 2, i + width / 2
        if axis == "y":
            ax.fill_between([a, b], [st["q1"], st["q1"]], [st["q3"], st["q3"]], color=face if fill else "none",
                            alpha=1.0 if fill else None)
            ax.plot([a, b, b, a, a], [st["q1"], st["q1"], st["q3"], st["q3"], st["q1"]], color=edge, linewidth=lw)
        else:
            ax.fill_between([st["q1"], st["q3"]], [a, a], [b, b], color=face if fill else "none")
            ax.plot([st["q1"], st["q3"], st["q3"], st["q1"], st["q1"]], [a, a, b, b, a], color=edge, linewidth=lw)
        _cross(ax, axis, a, b, st["med"], color=edge, linewidth=lw)
        _seg(ax, axis, i, st["whislo"], st["q1"], color=edge, linewidth=lw)
        _seg(ax, axis, i, st["q3"], st["whishi"], color=edge, linewidth=lw)
        cw = width / 4
        _cross(ax, axis, i - cw, i + cw, st["whislo"], color=edge, linewidth=lw)
        _cross(ax, axis, i - cw, i + cw, st["whishi"], color=edge, linewidth=lw)
        if st["fliers"] and showfliers:
            pts = [i] * len(st["fliers"])
            xs, ys = (pts, st["fliers"]) if axis == "y" else (st["fliers"], pts)
            ax.plot(xs, ys, linestyle="none", marker="d", markersize=fliersize or 5, color=edge)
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

def lineplot(data=None, *, x=None, y=None, hue=None, size=None, style=None, units=None, weights=None, palette=None,
             hue_order=None, hue_norm=None, sizes=None, size_order=None, size_norm=None, dashes=True, markers=None,
             style_order=None, estimator="mean", errorbar=("ci", 95), n_boot=1000, seed=None, orient="x", sort=True,
             err_style="band", err_kws=None, legend="auto", ci="deprecated", ax=None, **kwargs):
    """A line through y against x, or a sequence's values against their index: one value per x (repeated x values,
    which seaborn averages with a confidence band, are not in Sagebrush)."""
    if hue is not None or size is not None or style is not None or units is not None:
        raise _unsupported("lineplot's hue, size, style and units")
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
    # (a frame's column named by a number, as pandas allows: that name, written, as seaborn's "2")
    if isinstance(hue, (int, np.integer)) and not isinstance(hue, bool) and _is_frame(data) and hue in data.columns:
        return {"title": str(hue)}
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


def scatterplot(data=None, *, x=None, y=None, hue=None, size=None, style=None, palette=None, hue_order=None,
                hue_norm=None, sizes=None, size_order=None, size_norm=None, markers=True, style_order=None,
                legend="auto", ax=None, **kwargs):
    """y against x as points, as seaborn's scatterplot: one color per hue level (the color cycle, or a palette), or,
    for a numeric hue, a color along seaborn's cubehelix colormap; white edges on filled markers; strings on an axis
    as categories, at 0, 1, ... in the order they come. Returns the Axes."""
    if size is not None or style is not None:
        raise _unsupported("scatterplot's size and style")
    ax = _ax(ax)
    if hue is not None and not isinstance(hue, str) and hasattr(hue, "__len__") and len(hue) == 0:
        hue = None  # (an empty vector: no hue, as seaborn leaves it out)
    (xs, ys, hs), (xn, yn, hn) = _variables(data, x=x, y=y, hue=hue)
    if xs is None and ys is None:
        raise _unsupported("scatterplot(data) without x= and y=")
    if xs is None:
        xs = list(range(len(ys)))
    if ys is None:
        ys = list(range(len(xs)))
    _same_length(xs, ys, hs)
    xcat, ycat = _categories(xs), _categories(ys)
    rows = [i for i in range(len(xs)) if not _missing_value(xs[i]) and not _missing_value(ys[i])
            and (hs is None or not _missing_value(hs[i]))]
    px = [xcat.index(xs[i]) if xcat else float(xs[i]) for i in rows]
    py = [ycat.index(ys[i]) if ycat else float(ys[i]) for i in rows]
    kw = dict(kwargs)
    s = kw.pop("s", None)
    s_list = s is not None and not isinstance(s, str) and hasattr(s, "__len__")
    if s_list:
        area = float(np.percentile(np.asarray(s, dtype=float), 10)) if len(s) else 0.0
    else:
        area = float(s) if s is not None else plt.rcParams["lines.markersize"] ** 2
    lw = kw.pop("linewidth", kw.pop("linewidths", kw.pop("lw", None)))
    if lw is None:
        # (seaborn's: 0.08 times the root of the markers' area, of their 10th percentile for sizes given per point)
        lw = 0.08 * _math.sqrt(area)
    marker = kw.pop("marker", None)
    # (white edges only on a filled marker, as seaborn's, which takes the marker as "o" when not given (the points
    # are drawn with rcParams["scatter.marker"]): a marker of lines takes its face color, matplotlib's own default,
    # with no warning; an edge color given is passed on as given)
    from matplotlib.pyplot import _unfilled
    ec = kw.pop("edgecolor", kw.pop("edgecolors", kw.pop("ec", None if _unfilled(marker or "o") else "w")))
    alpha = kw.pop("alpha", None)
    label = kw.pop("label", None)
    color = kw.pop("color", None)
    c = kw.pop("c", None)
    if isinstance(c, str) and color is None:
        color, c = c, None
    if kw:
        raise _unsupported("scatterplot(%s=...)" % sorted(kw)[0])
    sz = list(s) if s_list else area
    from matplotlib.colors import to_hex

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
        ax.scatter(px, py, s=sz, c=cols, marker=marker, alpha=alpha, edgecolors=ec, linewidths=lw, label=label)
    elif c is not None and color is None:
        # (colors or values per point, passed to matplotlib as seaborn passes them)
        ax.scatter(px, py, s=sz, c=c, marker=marker, alpha=alpha, edgecolors=ec, linewidths=lw, label=label)
    else:
        col = _rgb(color) if color is not None else _rgb(ax._color(None, True))
        ax.scatter(px, py, s=sz, color=col, marker=marker, alpha=alpha, edgecolors=ec, linewidths=lw, label=label)
    for cats, ticks in ((xcat, ax.set_xticks), (ycat, ax.set_yticks)):
        if cats:
            ticks(list(range(len(cats))), [str(v) for v in cats])
    if xn:
        ax.set_xlabel(xn)
    if yn:
        ax.set_ylabel(yn)
    if legend and isinstance(legend, str) and legend not in ("auto", "brief", "full"):
        raise ValueError("`legend` must be 'auto', 'brief', 'full', or a boolean.")
    if look is not None and legend:
        # (an entry per level, titled with the hue variable's name; a numeric hue's "brief" legend, as "auto" makes
        # it for more than six levels, MaxNLocator's ticks over the levels' range instead, seaborn's rule)
        if numeric and (legend == "brief" or (legend in (True, "auto") and len(levels) > 6)):
            integer = all(isinstance(hs[i], (int, np.integer)) and not isinstance(hs[i], bool) for i in range(len(hs)))
            entries, texts = _brief_levels(levels, integer)
            colors = [hue_color(v) for v in entries]
        else:
            texts, colors = [str(v) for v in levels], [look[v] for v in levels]
        # (one entry per label, where it first comes, in the color of the last with it, as seaborn's legend data
        # keyed by the label: an integer variable's truncated ticks repeat, as may a level hue_order lists twice)
        by_label = {}
        for t, col in zip(texts, colors):
            by_label[t] = col
        texts, colors = list(by_label), list(by_label.values())
        if texts:
            # (seaborn's legend markers take the plot's keywords: a label among them, or sizes per point, raise there)
            if label is not None:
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
            ax.legend(handles, texts, **({"title": hn} if hn else {}))
    return ax


# ---------------------------------------------------------------- example datasets

_DATASET_SOURCE = "https://raw.githubusercontent.com/mwaskom/seaborn-data/master"


def load_dataset(name, cache=True, data_home=None, **kws):
    """One of seaborn's example datasets ("tips", "titanic", "mpg", ...) as a DataFrame, read as seaborn reads it:
    from seaborn's data repository online, <name>.csv, fetched by the page (on the command line, with this
    computer's network) and kept for the session; a dataset pinned in the folder's data snapshot (urllib.request's)
    is read from it instead, as seaborn reads its local cache (cache=True); data_home has nothing to keep on disk
    here. Offline, or where the page can't reach the repository, it raises URLError saying so. seaborn also makes some columns ordered
    categoricals (tips' day, for one); here the columns stay strings, and barplot and scatterplot take seaborn's
    ordered levels for tips, titanic, diamonds and exercise when given the frame returned."""
    if _is_frame(name):
        raise TypeError("This function accepts only strings (the name of an example dataset). You passed a pandas "
                        "DataFrame. If you have your own dataset, it is not necessary to use this function before "
                        "plotting.")
    import io
    import re
    import pandas as pd
    import _sbdata_live
    from urllib.error import URLError
    # (the name as seaborn writes it into the URL, an f-string: a str subclass's own __str__ too)
    key = f"{name}"
    url = "%s/%s.csv" % (_DATASET_SOURCE, key)
    # (seaborn's own check: a name that isn't one of the repository's datasets; here a name no file could have is
    # refused before anything is asked)
    unknown = ValueError("'%s' is not one of the example datasets." % (key,))
    if not isinstance(name, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", key):
        raise unknown
    text = None
    if cache:
        # (the folder's snapshot first, as urlopen replays it, never the network: what it pins, a failure too, is
        # the answer; only no snapshot, or none pinning the URL, leaves it to the live fetch)
        from urllib.request import urlopen
        try:
            with urlopen(url) as r:
                text = r.read().decode("utf-8")
        except URLError as e:
            reason = str(getattr(e, "reason", e))
            if reason.split(":")[0] not in ("no-snapshot", "outside-root", "not-pinned"):
                raise URLError("seaborn's example dataset %r is downloaded from %s, which Sagebrush can't do here (%s)"
                               % (key, url, reason)) from None
    try:
        if text is None:
            text = _sbdata_live.seaborn_dataset(key)
    except _sbdata_live.LiveDataError as e:
        if e.code == "not_found":
            raise unknown from None
        if e.code == "timeout":
            raise URLError("seaborn's example dataset %r needs a download from %s, which didn't finish in time"
                           % (key, url)) from None
        raise URLError("seaborn's example dataset %r needs a download from %s; this session has no network"
                       % (key, url)) from None
    df = pd.read_csv(io.StringIO(text), **kws)
    if len(df) and all(_missing_value(v) for v in df.iloc[-1].tolist()):  # (a last row of nothing, dropped)
        df = df.iloc[:-1]
    orders = _DATASET_ORDERS.get(key)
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


def _heat_lookup(tab, t, nan_first=False):
    """matplotlib's Colormap.__call__ over a table of N colors, for norm(v): a float t times N in t's own dtype
    (float32 kept, as matplotlib multiplies it in place), N itself the last entry, below 0 the first (the under color),
    at or above N the last (the over color), NaN the bad color, transparent; an integer t (a BoundaryNorm's) an index,
    clipped to the table. nan_first: NaN the first entry, as matplotlib's colormap takes a NaN it isn't told is bad
    (a masked array's NaN outside its mask) to the first."""
    n = len(tab)
    if t.dtype.kind in "iu":
        return [tab[min(max(int(k), 0), n - 1)] for k in t.tolist()]
    x = t * np.asarray(n, dtype=t.dtype) if t.dtype.kind == "f" else np.asarray(t, dtype=float) * n
    out = []
    for k in x.tolist():
        if k != k:
            out.append(tab[0] if nan_first else (0.0, 0.0, 0.0, 0.0))
        else:
            out.append(tab[0 if k < 0 else n - 1 if k >= n else int(k)])
    return out


def _cbar_limits(vmin, vmax):
    """The norm's limits once matplotlib's Colorbar has set them up, before the cells are drawn with it: unset, 0 and
    1; one value v, v -+ 10% (-0.1 and 0.1 for 0), nonfinite ones -0.1 and 0.1, as transforms.nonsingular with
    expander=0.1; reversed (vmin > vmax), vmax less 10% of itself (-0.1 for 0) to vmin, as matplotlib 3.11's colorbar
    leaves them (seen from outside: (5, 2) becomes (1.8, 5), (1, 0) becomes (-0.1, 1)). Others unchanged."""
    if vmin is None or vmax is None:
        vmin, vmax = 0.0, 1.0
    lo, hi = float(vmin), float(vmax)
    if not (_math.isfinite(lo) and _math.isfinite(hi)):
        return -0.1, 0.1
    if hi < lo:
        return (hi - 0.1 * abs(hi) if hi else -0.1), lo
    if hi == lo:
        return _nonsingular(lo, hi, expander=0.1)
    return vmin, vmax


class _HeatMappable:
    """What heatmap's colorbar reads: its colormap, range and norm (a LogNorm's colorbar is on a log scale)."""

    def __init__(self, tab, vmin, vmax, ax, norm=None):
        from matplotlib.colors import ListedColormap, to_hex
        self.cmap = ListedColormap([to_hex(c) for c in tab])
        self._clim, self._ax, self.norm = (vmin, vmax), ax, norm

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
    colorbar beside it. norm= (a Normalize, LogNorm, ..., or a scale's name, as matplotlib's pcolormesh takes it) maps
    the values to colors instead, its unset bounds from the finite values shown, vmin and vmax not passed to it (as
    seaborn leaves them out when a norm is given); a value it masks (a LogNorm's nonpositive ones) gets the colormap's
    bad color, transparent. As pcolormesh, cells of +-inf aren't drawn, and with a colorbar the norm's limits are
    those the colorbar sets (one value widened 10% each way) before the cells are colored. Returns the Axes."""
    norm = kwargs.pop("norm", None)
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
    # (pcolormesh also masks +-inf: not drawn nor annotated, though seaborn's vmin and vmax above take them)
    off = hidden | ~np.isfinite(values)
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
    ax = _ax(ax)
    from matplotlib.colors import to_hex
    from matplotlib.colors import Normalize
    if norm is None:
        # (seaborn's pcolormesh(vmin=vmin, vmax=vmax): a Normalize of them)
        norm = Normalize(vmin, vmax)
    else:
        # (as seaborn's: the norm goes to pcolormesh without vmin and vmax; vmin and vmax above only center the
        # colormap)
        from matplotlib.pyplot import _norm_for
        norm = _norm_for(norm, None, None)
    # (the values as pcolormesh's norm gets them, the whole grid at once: a float dtype kept (float32 computed in
    # float32), integers and booleans promoted as matplotlib's Normalize.process_value promotes them; the cells not
    # drawn NaN (matplotlib's masked ones; Sagebrush has no masked arrays))
    kind = raw.dtype.kind
    grid = np.array(raw if kind in "fiub" else values,
                    dtype=raw.dtype if kind == "f" else np.promote_types(raw.dtype, np.float32) if kind in "iub" else float)
    grid[off] = np.nan
    # (its unset bounds from the cells drawn; none: those of matplotlib's wholly masked array, 0)
    fin = grid[~off]
    norm.autoscale_None(fin if fin.size else np.array([0.0]))
    if cbar:
        # (the colorbar, made before the figure is drawn, sets the norm's limits the cells are then colored with)
        norm.vmin, norm.vmax = _cbar_limits(norm.vmin, norm.vmax)
    t = np.asarray(norm(grid))
    if t.shape != grid.shape:
        t = np.broadcast_to(t, grid.shape)
    # (matplotlib's colormap takes the bad cells from the mask when some cell is masked (not drawn, or masked by a
    # LogNorm), from NaN only when none is: so with a cell masked, a NaN a Normalize gives (vmin -inf) is the first
    # color)
    from matplotlib.colors import LogNorm
    cell = _heat_lookup(tab, t[~off], nan_first=bool(off.any()) and not isinstance(norm, LogNorm))
    cell.reverse()
    rects, colors, texts = [], [], []
    for i in range(nr):
        for j in range(nc):
            if off[i, j]:
                continue
            c = cell.pop()
            rects.append((j, i, 1, 1))
            # (a masked value's bad color, (0, 0, 0, 0): the cell not painted)
            colors.append("none" if len(c) == 4 and c[3] == 0 else to_hex(c))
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
            # (annot_kws: the text's properties, over the color and alignment, as seaborn's)
            ax.text(x, y, ("{:" + fmt + "}").format(val), **{
                "color": ".15" if _luminance(c) > 0.408 else "w", "ha": "center", "va": "center", **kws})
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
        art = _HeatMappable(tab, norm.vmin, norm.vmax, ax, norm)
        (fig if fig is not None else plt.gcf()).colorbar(art, cax=cbar_ax, ax=None if cbar_ax is not None else ax,
                                                          **(cbar_kws or {}))
    return ax


def _order(values, given=None):
    """seaborn's categorical order: the given order, else the levels as they first appear, sorted when they are
    all numbers"""
    if given is not None:
        return list(given)
    out = []
    for v in values:
        if not _missing_value(v) and v not in out:
            out.append(v)
    if out and all(_is_number(v) for v in out):
        out.sort()
    return out


class _Grid:
    """a grid of Axes as seaborn's numpy array of them: grid[i, j], grid[i] (a row), its rows when iterated,
    shape, flat and ravel()"""

    def __init__(self, nr, nc):
        self._rows = [[None] * nc for _ in range(nr)]
        self.shape = (nr, nc)

    def __getitem__(self, k):
        if isinstance(k, tuple):
            return self._rows[k[0]][k[1]]
        return self._rows[k]

    def __setitem__(self, k, v):
        self._rows[k[0]][k[1]] = v

    def __iter__(self):
        return iter(self._rows)

    def __len__(self):
        return len(self._rows)

    @property
    def flat(self):
        return iter([a for r in self._rows for a in r])

    def ravel(self):
        return [a for r in self._rows for a in r]

    def __repr__(self):
        return "array(%r, dtype=object)" % (self._rows,)


class PairGrid:
    """pairplot's grid: axes (rows the y variables, columns the x variables; None where corner=True leaves a
    cell out), diag_axes, figure, x_vars, y_vars"""

    def __init__(self, figure, axes, diag_axes, x_vars, y_vars):
        self.figure = self.fig = figure
        self.axes, self.diag_axes = axes, diag_axes
        self.x_vars, self.y_vars = list(x_vars), list(y_vars)
        self._legend = None

    def set(self, **kwargs):
        for row in self.axes:
            for ax in row:
                if ax is not None:
                    for k, v in kwargs.items():
                        getattr(ax, "set_" + k)(v)
        return self

    def savefig(self, *args, **kwargs):
        self.figure.savefig(*args, **kwargs)


def _pair_densities(ax, data, x, hue, levels, look, kws):
    """pairplot's diagonal with hue: a Gaussian density of x per hue level shown, drawn last level first in the
    level's color, filled at alpha 0.25 unless fill=False, as seaborn's kdeplot draws them on the grid's diagonal.
    As kdeplot's: common_norm (default) scales each by its share of all the rows with an x and a hue, the levels
    hue_order leaves out included; common_grid evaluates all on one support, fitted to all those rows; bw_method,
    bw_adjust, gridsize, cut and clip as its KDE's; a level of fewer than 2 values or none apart is skipped."""
    xs, hs = data[x].tolist(), data[hue].tolist()
    rows = [(float(a), h) for a, h in zip(xs, hs) if not _missing_value(a) and not _missing_value(h) and _math.isfinite(float(a))]
    gridsize, cut, clip = int(kws.get("gridsize", 200)), kws.get("cut", 3), kws.get("clip")
    bw_method, bw_adjust = kws.get("bw_method", "scott"), kws.get("bw_adjust", 1.0)
    support = None
    if kws.get("common_grid", False) and len(rows) > 1:
        every = np.asarray([a for a, _ in rows], dtype=float)
        support = _kde_support(every, _kde_bandwidth(every, bw_method, bw_adjust), gridsize, cut, clip)
    for lev in levels[::-1]:
        v = np.asarray([a for a, h in rows if h == lev], dtype=float)
        if v.size < 2 or _math.isclose(float(np.var(v, ddof=1)), 0):
            continue
        gx, gy = _kde(v, gridsize, cut, bw_adjust, clip, bw_method, support)
        if kws.get("common_norm", True):
            gy = gy * (v.size / len(rows))
        gx, gy = gx.tolist(), gy.tolist()
        col = look[lev]
        if kws.get("fill", True):
            ax.fill_between(gx, gy, 0, color=col, alpha=kws.get("alpha", 0.25))
        ax.plot(gx, gy, color=col, linewidth=kws.get("linewidth", kws.get("lw", 1.5)))
    ax.set_ylabel("Density")
    # (the densities' axis starts at 0, a fill's sticky base, as kdeplot's)
    ax._opts.setdefault("_bars", True)
    ax._opts.setdefault("_ysticky", []).append(0.0)


def pairplot(data, *, hue=None, hue_order=None, palette=None, vars=None, x_vars=None, y_vars=None, kind="scatter",
             diag_kind="auto", markers=None, height=2.5, aspect=1, corner=False, dropna=False, plot_kws=None,
             diag_kws=None, grid_kws=None, size=None):
    """Each pair of a frame's numeric columns as a scatter plot, in a grid with each column's distribution on
    the diagonal (a histogram, or a density per hue level, on a twin of the cell's Axes with its axis hidden),
    as seaborn's pairplot. Returns a PairGrid."""
    if not _is_frame(data):
        raise TypeError("'data' must be pandas DataFrame object, not: %s" % type(data))
    if kind != "scatter":
        raise NotImplementedError("pairplot(kind=%r): Sagebrush's seaborn draws kind='scatter'" % (kind,))
    if markers is not None or grid_kws:
        raise NotImplementedError("pairplot(markers=, grid_kws=): not in Sagebrush's seaborn")
    if size is not None:
        height = size
    # (the frame's own column keys, an integer label included; only what's shown is a string)
    cols = list(data.columns)

    # (seaborn's variable_type: a categorical column is not numeric; one of only missing values, or none, is)
    def numeric(c):
        if str(getattr(data[c], "dtype", "")) == "category":
            return False
        return all(_is_number(v) or _missing_value(v) for v in data[c].tolist())
    # (a single name is one variable, before the other side's default)
    if x_vars is not None and np.isscalar(x_vars):
        x_vars = [x_vars]
    if y_vars is not None and np.isscalar(y_vars):
        y_vars = [y_vars]
    if vars is not None:
        x_vars = y_vars = list(vars)
    if x_vars is None or y_vars is None:
        found = [c for c in cols if c != hue and numeric(c)]
        x_vars = list(x_vars) if x_vars is not None else found
        y_vars = list(y_vars) if y_vars is not None else found
    x_vars, y_vars = list(x_vars), list(y_vars)
    if diag_kind == "auto":
        diag_kind = "hist" if hue is None else "kde"
    # the hue levels and their colors, from the whole frame once, for every cell and the legend: as seaborn's
    # PairGrid, a categorical order (sorted numbers, else as they first appear)
    hue_kw = {}
    if hue is not None:
        hs = _column(data, hue)
        hs = hs.tolist() if hasattr(hs, "tolist") else list(hs)
        levels, look, _, _ = _hue_mapping(hs, palette, _order(hs, hue_order if hue_order is not None else _known_order(data, hue)))
        hue_kw = {"hue_order": levels, "palette": look}
    nr, nc = len(y_vars), len(x_vars)
    fig = plt.figure(figsize=(nc * height * aspect, nr * height))
    axes = _Grid(nr, nc)
    diag, twin = [], {}
    scattered = []
    for i, yv in enumerate(y_vars):
        for j, xv in enumerate(x_vars):
            if corner and j > i:
                axes[i, j] = None
                continue
            ax = fig.add_subplot(nr, nc, i * nc + j + 1)
            axes[i, j] = ax
            # (a cell whose x and y are the same variable, wherever it is, gets that variable's distribution, as
            #  seaborn's map_diag; with diag_kind=None every cell is a scatter plot)
            if diag_kind is not None and xv == yv:
                # (on a twin of the cell's Axes, its own axis hidden: the cell keeps the row variable's y
                #  scale, as seaborn's)
                dax = ax.twinx()
                dax.axis("off")
                # (legend= is pairplot's own: the grid has one legend, its hue's; one in diag_kws is accepted, as seaborn's)
                dk = dict(diag_kws or {})
                dk.pop("legend", None)
                if diag_kind == "hist":
                    histplot(data=data, x=xv, hue=hue, ax=dax, legend=False, **hue_kw, **dk)
                else:
                    dk.setdefault("fill", True)
                    if hue is None:
                        drawn = len(dax._prims)
                        kdeplot(data=data, x=xv, ax=dax, legend=False, **hue_kw, **dk)
                        # (its axis from 0, a fill's sticky base, as seaborn's; none for a density skipped)
                        if len(dax._prims) > drawn:
                            dax._opts.setdefault("_ysticky", []).append(0.0)
                    else:
                        _pair_densities(dax, data, xv, hue, levels, look, dk)
                diag.append(dax)
                twin[(i, j)] = dax
            else:
                pk = dict(plot_kws or {})
                scatterplot(data=data, x=xv, y=yv, hue=hue, ax=ax, legend=False, **hue_kw, **pk)
                scattered.append((i, j))
    # each column's x and each row's y shared, as seaborn's grid (sharex="col", sharey="row"): the data's range
    # over the column's (or row's) cells, the diagonal's twin included for x, with matplotlib's margins
    from _graphics import Panel

    def bounds(a):
        return Panel(a._prims).data_bbox() if a is not None and a._prims else None

    # (matplotlib's nonsingular: an infinite range, or values all near zero, to (-expander, expander); a range too
    #  narrow for its values widened by expander of each)
    def nonsingular(lo, hi, expander, tiny):
        if not (_math.isfinite(lo) and _math.isfinite(hi)):
            return -expander, expander
        big = max(abs(lo), abs(hi))
        if big < (1e6 / tiny) * 2.2250738585072014e-308:
            return -expander, expander
        if hi - lo <= big * tiny:
            return (-expander, expander) if lo == 0 and hi == 0 else (lo - expander * abs(lo), hi + expander * abs(hi))
        return lo, hi

    # (the data's range as matplotlib's autoscale gives it: made nonsingular, the margins added, then the view
    #  limits made nonsingular again, as its locator's: (-1e-12, 1e-12) when the margins overflow)
    def spread(lo, hi, m):
        lo, hi = nonsingular(lo, hi, 0.05, 1e-15)
        return nonsingular(lo - m * (hi - lo), hi + m * (hi - lo), 1e-12, 1e-13)
    xm, ym = float(_mpl.rcParams["axes.xmargin"]), float(_mpl.rcParams["axes.ymargin"])
    for j in range(nc):
        tw = [d for (_, c), d in twin.items() if c == j]
        bb = [b for b in [bounds(axes[i, j]) for i in range(nr)] + [bounds(d) for d in tw] if b]
        if bb:
            lim = spread(min(b[0] for b in bb), max(b[1] for b in bb), xm)
            for i in range(nr):
                if axes[i, j] is not None:
                    axes[i, j].set_xlim(*lim)
            for d in tw:
                d.set_xlim(*lim)
    for i in range(nr):
        bb = [b for b in [bounds(axes[i, j]) for j in range(nc)] if b]
        # (a row with no data at all: every cell as its scatter plots' empty view, the row's axis being shared)
        empty = [axes[i, j].get_ylim() for j in range(nc) if (i, j) in scattered] if not bb else []
        if bb or empty:
            lim = spread(min(b[2] for b in bb), max(b[3] for b in bb), ym) if bb else empty[0]
            for j in range(nc):
                if axes[i, j] is not None:
                    axes[i, j].set_ylim(*lim)
    if diag_kind == "hist" and len(diag) > 1:
        # (the histograms' y axes shared, as seaborn's diag_sharey for hist: over the ones with bars of some height,
        #  an empty column's single empty bin adding nothing to the shared view)
        tall = [d for d in diag if (lambda b: b and b[3] > b[2])(bounds(d))] or diag
        lo = min(d.get_ylim()[0] for d in tall)
        hi = max(d.get_ylim()[1] for d in tall)
        for d in diag:
            d.set_ylim(lo, hi)
    # labels on the outer Axes only: x on the bottom row, y on the left column, as seaborn's
    for i in range(nr):
        for j in range(nc):
            ax = axes[i, j]
            if ax is None:
                continue
            bottom = i == nr - 1
            # (a corner plot hides its diagonal cells' own y axes, the densities' scale being the only one there, as
            #  seaborn's: their labels blanked, their tick positions kept, so set_yticklabels still works; their tick
            #  marks still drawn, Sagebrush's Axes having no way to hide them alone)
            hidden_y = corner and (i, j) in twin
            ax.set_xlabel(str(x_vars[j]) if bottom else "")
            ax.set_ylabel(str(y_vars[i]) if j == 0 and not hidden_y else "")
            # (the inner tick labels blanked; setting ticks widens the view to them, so the limits are kept)
            if not bottom:
                t, lim = ax.get_xticks(), ax.get_xlim()
                ax.set_xticks(t, [""] * len(t))
                ax.set_xlim(*lim)
            if j != 0 or hidden_y:
                t, lim = ax.get_yticks(), ax.get_ylim()
                ax.set_yticks(t, [""] * len(t))
                ax.set_ylim(*lim)
    g = PairGrid(fig, axes, diag, x_vars, y_vars)
    if hue is not None:
        # the hue legend, titled with the hue variable, on the top right Axes (seaborn puts it beside the grid)
        from _graphics import Points
        r = 6 * (100 / 72) / 2
        # (its entries from the scatter plots, as seaborn's legend data: a grid of only the diagonal, none, its title kept)
        shown = levels if scattered else []
        handles = [_Handle(Points([], [], marker="o", size=r, color=_mpl.colors.to_hex(look[v]))) for v in shown]
        target = axes[0, nc - 1] if axes[0, nc - 1] is not None else axes[nr - 1, nc - 1]
        target.legend(handles, [str(v) for v in shown], **_hue_title(data, hue))
        g._legend = target.get_legend()
    return g


# (a FacetGrid's or JointGrid's missing public attribute says it is not in Sagebrush yet; a name the module lacks keeps
# its own NotImplementedError above, naming what is)
try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
