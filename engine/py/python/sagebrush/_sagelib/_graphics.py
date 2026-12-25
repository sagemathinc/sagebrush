"""Graphics for sagebrush: composable primitives that keep their data,
rendered to SVG.

This is the engine under both plotting APIs: Sage's (``plot``, ``point``,
``line``, ... in ``sage_all``) and ``matplotlib.pyplot``.  A figure is a list
of panels (axes); a panel is a list of primitives plus options.  The SVG is
plain text, deterministic, and self-describing:

- every panel carries its data ranges and pixel box (``data-*`` attributes),
  so a browser can show coordinates under the mouse;
- the figure has a text description (``role="img"`` and ``aria-label``),
  for screen readers and for agents that cannot see the picture;
- text and axes use ``currentColor``, so a plot follows a page's light or
  dark theme (saved files render it as black).
"""

import math
import sys

# ------------------------------------------------------------------ colors

TAB10 = ["#1f77b4", "#ff7f0e", "#2ca02c", "#d62728", "#9467bd",
         "#8c564b", "#e377c2", "#7f7f7f", "#bcbd22", "#17becf"]
_BASE = {"b": "#0000ff", "g": "#008000", "r": "#ff0000", "c": "#00bfbf",
         "m": "#bf00bf", "y": "#bfbf00", "k": "#000000", "w": "#ffffff"}
_TAB = {"tab:" + n: c for n, c in zip(
    ["blue", "orange", "green", "red", "purple", "brown", "pink", "gray", "olive", "cyan"], TAB10)}


# The CSS named colors (CSS Color Module Level 4), which are matplotlib's names, and Sage's
# (sage.plot.colors: the same names and values, without rebeccapurple, with "automatic")
CSS_COLORS = {
    "aliceblue": "#f0f8ff", "antiquewhite": "#faebd7", "aqua": "#00ffff", "aquamarine": "#7fffd4",
    "azure": "#f0ffff", "beige": "#f5f5dc", "bisque": "#ffe4c4", "black": "#000000", "blanchedalmond": "#ffebcd",
    "blue": "#0000ff", "blueviolet": "#8a2be2", "brown": "#a52a2a", "burlywood": "#deb887", "cadetblue": "#5f9ea0",
    "chartreuse": "#7fff00", "chocolate": "#d2691e", "coral": "#ff7f50", "cornflowerblue": "#6495ed",
    "cornsilk": "#fff8dc", "crimson": "#dc143c", "cyan": "#00ffff", "darkblue": "#00008b", "darkcyan": "#008b8b",
    "darkgoldenrod": "#b8860b", "darkgray": "#a9a9a9", "darkgreen": "#006400", "darkgrey": "#a9a9a9",
    "darkkhaki": "#bdb76b", "darkmagenta": "#8b008b", "darkolivegreen": "#556b2f", "darkorange": "#ff8c00",
    "darkorchid": "#9932cc", "darkred": "#8b0000", "darksalmon": "#e9967a", "darkseagreen": "#8fbc8f",
    "darkslateblue": "#483d8b", "darkslategray": "#2f4f4f", "darkslategrey": "#2f4f4f", "darkturquoise": "#00ced1",
    "darkviolet": "#9400d3", "deeppink": "#ff1493", "deepskyblue": "#00bfff", "dimgray": "#696969",
    "dimgrey": "#696969", "dodgerblue": "#1e90ff", "firebrick": "#b22222", "floralwhite": "#fffaf0",
    "forestgreen": "#228b22", "fuchsia": "#ff00ff", "gainsboro": "#dcdcdc", "ghostwhite": "#f8f8ff",
    "gold": "#ffd700", "goldenrod": "#daa520", "gray": "#808080", "green": "#008000", "greenyellow": "#adff2f",
    "grey": "#808080", "honeydew": "#f0fff0", "hotpink": "#ff69b4", "indianred": "#cd5c5c", "indigo": "#4b0082",
    "ivory": "#fffff0", "khaki": "#f0e68c", "lavender": "#e6e6fa", "lavenderblush": "#fff0f5",
    "lawngreen": "#7cfc00", "lemonchiffon": "#fffacd", "lightblue": "#add8e6", "lightcoral": "#f08080",
    "lightcyan": "#e0ffff", "lightgoldenrodyellow": "#fafad2", "lightgray": "#d3d3d3", "lightgreen": "#90ee90",
    "lightgrey": "#d3d3d3", "lightpink": "#ffb6c1", "lightsalmon": "#ffa07a", "lightseagreen": "#20b2aa",
    "lightskyblue": "#87cefa", "lightslategray": "#778899", "lightslategrey": "#778899", "lightsteelblue": "#b0c4de",
    "lightyellow": "#ffffe0", "lime": "#00ff00", "limegreen": "#32cd32", "linen": "#faf0e6", "magenta": "#ff00ff",
    "maroon": "#800000", "mediumaquamarine": "#66cdaa", "mediumblue": "#0000cd", "mediumorchid": "#ba55d3",
    "mediumpurple": "#9370db", "mediumseagreen": "#3cb371", "mediumslateblue": "#7b68ee",
    "mediumspringgreen": "#00fa9a", "mediumturquoise": "#48d1cc", "mediumvioletred": "#c71585",
    "midnightblue": "#191970", "mintcream": "#f5fffa", "mistyrose": "#ffe4e1", "moccasin": "#ffe4b5",
    "navajowhite": "#ffdead", "navy": "#000080", "oldlace": "#fdf5e6", "olive": "#808000", "olivedrab": "#6b8e23",
    "orange": "#ffa500", "orangered": "#ff4500", "orchid": "#da70d6", "palegoldenrod": "#eee8aa",
    "palegreen": "#98fb98", "paleturquoise": "#afeeee", "palevioletred": "#db7093", "papayawhip": "#ffefd5",
    "peachpuff": "#ffdab9", "peru": "#cd853f", "pink": "#ffc0cb", "plum": "#dda0dd", "powderblue": "#b0e0e6",
    "purple": "#800080", "rebeccapurple": "#663399", "red": "#ff0000", "rosybrown": "#bc8f8f",
    "royalblue": "#4169e1", "saddlebrown": "#8b4513", "salmon": "#fa8072", "sandybrown": "#f4a460",
    "seagreen": "#2e8b57", "seashell": "#fff5ee", "sienna": "#a0522d", "silver": "#c0c0c0", "skyblue": "#87ceeb",
    "slateblue": "#6a5acd", "slategray": "#708090", "slategrey": "#708090", "snow": "#fffafa",
    "springgreen": "#00ff7f", "steelblue": "#4682b4", "tan": "#d2b48c", "teal": "#008080", "thistle": "#d8bfd8",
    "tomato": "#ff6347", "turquoise": "#40e0d0", "violet": "#ee82ee", "wheat": "#f5deb3", "white": "#ffffff",
    "whitesmoke": "#f5f5f5", "yellow": "#ffff00", "yellowgreen": "#9acd32"}

def to_color(c, default=None):
    """A CSS color from a name, hex string, matplotlib code or RGB(A) tuple."""
    if c is None or c == "automatic":
        return default
    if isinstance(c, str):
        if c in _BASE:
            return _BASE[c]
        if len(c) == 2 and c[0] == "C" and c[1].isdigit():
            return TAB10[int(c[1])]
        if c in _TAB:
            return _TAB[c]
        try:  # a grayscale level, as in matplotlib: "0.5"
            v = float(c)
            if 0 <= v <= 1:
                g = round(v * 255)
                return "#%02x%02x%02x" % (g, g, g)
        except ValueError:
            pass
        return c
    if isinstance(c, (tuple, list)) and len(c) in (3, 4):
        r, g, b = (max(0, min(255, round(float(v) * 255))) for v in c[:3])
        return "#%02x%02x%02x" % (r, g, b)
    return str(c)


def cmap_table(name):
    """A colormap's table of N (r, g, b) floats, exactly matplotlib 3.11.1's
    (a "_r" suffix reverses), or None for a name matplotlib lacks.  The
    tables (_cmap_data) are imported the first time one is used."""
    from _cmap_data import KNOWN, table
    return table(name) if name in KNOWN else None


def cmap_size(name):
    """A colormap's number of colors N, exactly matplotlib's, without making
    its table; None for a name matplotlib lacks."""
    from _cmap_data import KNOWN, size
    return size(name) if name in KNOWN else None


def colormap(t, name="viridis"):
    """The color at t of a colormap: its entry floor(N t) of its N colors, as
    matplotlib indexes it (the first for t <= 0 or NaN, the last for t >= 1),
    as a CSS color (each channel rounded to a byte, as matplotlib's to_hex).
    A name matplotlib lacks is viridis here: its callers check the names."""
    if not isinstance(name, str) and hasattr(name, "_color"):  # a matplotlib.colors colormap
        return name._color(0.0 if t != t else max(0.0, min(1.0, t)))
    tab = cmap_table(name if isinstance(name, str) else "viridis") or cmap_table("viridis")
    n = len(tab)
    i = 0 if t != t or t <= 0 else n - 1 if t >= 1 else min(n - 1, int(t * n))
    r, g, b = tab[i]
    return "#%02x%02x%02x" % (round(r * 255), round(g * 255), round(b * 255))


def rgb_bytes(c):
    """A color's (r, g, b) bytes (black for one it can't read)."""
    c = to_color(c) or "#000000"
    if c.startswith("#") and len(c) in (4, 5):  # (#rgb and #rgba: each digit doubled)
        return tuple(17 * int(d, 16) for d in c[1:4])
    if c.startswith("#") and len(c) >= 7:
        return (int(c[1:3], 16), int(c[3:5], 16), int(c[5:7], 16))
    if c.startswith("rgb"):
        v = [int(float(t)) for t in c[c.index("(") + 1:c.index(")")].split(",")[:3]]
        return tuple(v)
    return (0, 0, 0)


def image_rgba(F, cmap, lo, hi):
    """The colors of a grid F of reals (a 2D numpy array) as matplotlib's imshow
    draws them, an (h, w, 4) uint8 array: each value through the colormap's N
    colors between lo and hi (index floor(N t), t clipped to [0, 1]; constant
    data, lo = hi, the first color), NaN and +-inf (the "bad" color) transparent;
    a colormap object draws from its own table, its alpha kept.  pyplot's imshow and Sage's matrix_plot share it."""
    import numpy as np
    name = cmap or "viridis"
    # (matplotlib's Normalize: vmin above vmax refused, and constant data, vmin
    # equal to vmax, all 0, the colormap's first color)
    if lo > hi:
        raise ValueError("minvalue must be less than or equal to maxvalue")
    t = (F - lo) / (hi - lo) if hi > lo else np.zeros(F.shape)
    if not isinstance(name, str) and hasattr(name, "_table"):
        # (a colormap object, matplotlib's own or a custom one: its pixels as matplotlib draws them,
        # cmap(norm(A), bytes=True), each color's alpha kept; NaN and +-inf, which imshow masks, transparent)
        return np.asarray(name(np.where(np.isfinite(F), t, np.nan), bytes=True), dtype=np.uint8)
    tab = cmap_table(name) if isinstance(name, str) else None
    if tab is not None:
        # (matplotlib's table of N colors, each value times 255 truncated to a byte, as it renders)
        n = len(tab)
        lut = np.zeros((n + 1, 4), dtype=np.uint8)
        for i in range(n):
            lut[i] = tuple(int(v * 255) for v in tab[i]) + (255,)
    else:
        n = 256
        lut = np.zeros((257, 4), dtype=np.uint8)
        for i in range(256):
            r, g, b = rgb_bytes(colormap(i / 255, name))
            lut[i] = (r, g, b, 255)
    # (index floor(N t), t clipped to [0, 1]; NaN and +-inf, which imshow masks, the "bad" color, transparent)
    idx = np.clip(np.floor(np.where(np.isfinite(t), t, 0.0) * n), 0, n - 1).astype(int)
    idx = np.where(np.isfinite(F), idx, n)
    return lut[idx]


def png_url(pixels, palette=None):
    """A data: URL of a PNG: an (h, w, 4) uint8 array of colors, or an (h, w)
    uint8 array of indices into `palette` [(r, g, b, a), ...]."""
    import zlib, struct, base64
    h, w = int(pixels.shape[0]), int(pixels.shape[1])
    bpp = 1 if palette is not None else 4
    raw, row = pixels.tobytes(), w * bpp
    data = b"".join(b"\x00" + raw[i * row:(i + 1) * row] for i in range(h))

    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    if palette is not None:
        head = chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 3, 0, 0, 0))
        head += chunk(b"PLTE", bytes([v for c in palette for v in c[:3]]))
        head += chunk(b"tRNS", bytes([c[3] for c in palette]))
    else:
        head = chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
    png = b"\x89PNG\r\n\x1a\n" + head + chunk(b"IDAT", zlib.compress(data, 9)) + chunk(b"IEND", b"")
    return "data:image/png;base64," + base64.b64encode(png).decode("ascii")


# (matplotlib's legend locations, by their codes)
LEGEND_LOCS = ("best", "upper right", "upper left", "lower left", "lower right", "right", "center left", "center right",
               "lower center", "upper center", "center")

DASHES = {"-": None, "solid": None, "--": "6,4", "dashed": "6,4", ":": "1.5,3",
          "dotted": "1.5,3", "-.": "6,3,1.5,3", "dashdot": "6,3,1.5,3", "": None, "None": None}


# ------------------------------------------------------------------ numbers

def _raw_float(v):
    """v as a float for a primitive's data, an integer past the doubles'
    range as an infinity of its sign (as Sage's xdata records it)."""
    if v is None:
        return None
    try:
        return float(v)
    except OverflowError:
        return math.inf if v > 0 else -math.inf


def _finite(v):
    try:
        v = float(v)
    except (TypeError, ValueError, OverflowError):
        return None
    if v != v or v in (math.inf, -math.inf):
        return None
    return v


# (loc 'best' counts a plot's lines and points as arrays from this many points: Graphics._best_legend_loc)
_BEST_VECTOR = 1000


def _quiet(np, f):
    """f under np.errstate(all="ignore"): its float overflow and invalid values as Python's floats have them"""
    def g(*a):
        with np.errstate(all="ignore"):
            return f(*a)
    return g


def _map_arrays(np, P, xs, ys):
    """P.map(x, y, clamp=False) of each point as arrays (px, py, ok): ok where both coordinates map (not None, and
    above 0 on a log axis), with P.map's operations in its order, so the same floats"""
    def arr(vals, log):
        a = np.array(vals, dtype=float) if None not in vals else np.array([math.nan if v is None else v for v in vals], dtype=float)
        if log:
            # (log10 as math's, each value; not numpy's, whose last bit may differ)
            a = np.array([math.log10(v) if v is not None and v > 0 else math.nan for v in vals], dtype=float)
        return a
    tx, ty = arr(xs, P.xlog), arr(ys, P.ylog)
    ok = ~(np.isnan(tx) | np.isnan(ty))
    tx, ty = np.where(ok, tx, 0.0), np.where(ok, ty, 0.0)
    px = P.left + (tx - P._x0) / (P._x1 - P._x0) * P.w
    py = P.top + P.h - (ty - P._y0) / (P._y1 - P._y0) * P.h
    return px, py, ok


def _fmt_printf(v):
    """Coordinates in the SVG: two decimals, no trailing zeros."""
    s = "%.2f" % v
    if "." in s:
        s = s.rstrip("0").rstrip(".")
    return "0" if s == "-0" else s


def _fmt_int(v):
    """_fmt_printf's text, from the number of hundredths as an integer: in
    Sagebrush's Python an integer's digits cost a fraction of a float's.
    Within a hair of half a hundredth (where the rounding of v * 100 could
    decide), and for the huge, it is _fmt_printf's own."""
    n = v * 100.0
    if not -1e15 < n < 1e15:
        return _fmt_printf(v)
    f = math.floor(n)
    d = n - f
    if -1e-6 < d - 0.5 < 1e-6:
        return _fmt_printf(v)
    r = f + 1 if d > 0.5 else f
    if r == 0:
        return "0"
    a = -r if r < 0 else r
    q, m = a // 100, a % 100
    if m == 0:
        s = str(q)
    elif m < 10:
        s = str(q) + ".0" + str(m)
    else:
        s = str(q) + "." + (str(m // 10) if m % 10 == 0 else str(m))
    return "-" + s if r < 0 else s


# (CPython's printf is the faster there)
_fmt = _fmt_printf if sys.implementation.name == "cpython" else _fmt_int


def _esc(s):
    return str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")


# ------------------------------------------------------------ math in text

_TEX_SYMBOLS = {
    "alpha": "α", "beta": "β", "gamma": "γ", "delta": "δ", "epsilon": "ϵ", "varepsilon": "ε", "zeta": "ζ", "eta": "η",
    "theta": "θ", "vartheta": "ϑ", "iota": "ι", "kappa": "κ", "lambda": "λ", "mu": "μ", "nu": "ν", "xi": "ξ", "pi": "π",
    "varpi": "ϖ", "rho": "ρ", "varrho": "ϱ", "sigma": "σ", "varsigma": "ς", "tau": "τ", "upsilon": "υ", "phi": "ϕ",
    "varphi": "φ", "chi": "χ", "psi": "ψ", "omega": "ω", "Gamma": "Γ", "Delta": "Δ", "Theta": "Θ", "Lambda": "Λ",
    "Xi": "Ξ", "Pi": "Π", "Sigma": "Σ", "Upsilon": "Υ", "Phi": "Φ", "Psi": "Ψ", "Omega": "Ω",
    "pm": "±", "mp": "∓", "times": "×", "cdot": "·", "div": "÷", "infty": "∞", "partial": "∂", "nabla": "∇",
    "leq": "≤", "le": "≤", "geq": "≥", "ge": "≥", "neq": "≠", "ne": "≠", "approx": "≈", "sim": "∼", "simeq": "≃",
    "equiv": "≡", "propto": "∝", "langle": "⟨", "rangle": "⟩", "prime": "′", "circ": "∘", "degree": "°",
    "to": "→", "rightarrow": "→", "leftarrow": "←", "Rightarrow": "⇒", "in": "∈", "sum": "∑", "prod": "∏", "int": "∫",
    "oint": "∮", "sqrt": "√", "ell": "ℓ", "hbar": "ℏ", "Re": "ℜ", "Im": "ℑ", "ldots": "…", "cdots": "⋯", "dots": "…",
    "%": "%", "$": "$", "{": "{", "}": "}", "_": "_", "#": "#", "&": "&", ",": "\u2009", ";": "\u2005", ":": "\u2005",
    "!": "", " ": " ", "quad": "\u2003", "qquad": "\u2003\u2003", "log": "log", "ln": "ln", "exp": "exp",
    "sin": "sin", "cos": "cos", "tan": "tan", "max": "max", "min": "min", "lim": "lim", "det": "det",
}
# (logic, sets, relations, operators and arrows: matplotlib 3.11.1's
# characters for these names, as "name char" pairs)
_more = ('neg ¬ wedge ∧ vee ∨ forall ∀ exists ∃ nexists ∄ Leftarrow ⇐ Leftrightarrow ⇔ leftrightarrow ↔ '
         'Longrightarrow ⟹ Longleftarrow ⟸ Longleftrightarrow ⟺ longrightarrow ⟶ longleftarrow ⟵ '
         'longleftrightarrow ⟷ mapsto ↦ longmapsto ⟼ hookrightarrow ↪ hookleftarrow ↩ uparrow ↑ downarrow ↓ '
         'updownarrow ↕ Uparrow ⇑ Downarrow ⇓ nearrow ↗ searrow ↘ swarrow ↙ nwarrow ↖ rightleftharpoons ⇌ '
         'leftrightarrows ⇆ rightharpoonup ⇀ leadsto ⇝ top ⊤ bot ⊥ vdash ⊢ dashv ⊣ models ⊧ cup ∪ cap ∩ '
         'subset ⊂ subseteq ⊆ supset ⊃ supseteq ⊇ subsetneq ⊊ supsetneq ⊋ setminus ∖ smallsetminus ∖ emptyset '
         '∅ varnothing ∅ notin ∉ ni ∋ sqcup ⊔ sqcap ⊓ sqsubseteq ⊑ sqsupseteq ⊒ uplus ⊎ ll ≪ gg ≫ prec ≺ succ '
         '≻ preceq ≼ succeq ≽ cong ≅ perp ⟂ parallel ∥ mid ∣ nmid ∤ leqslant ⩽ geqslant ⩾ asymp ≍ doteq ≐ '
         'lesssim ≲ gtrsim ≳ nleq ≰ ngeq ≱ nsim ≁ ncong ≇ nequiv ≢ oplus ⊕ otimes ⊗ ominus ⊖ odot ⊙ oslash ⊘ '
         'ast ∗ star ⋆ bullet ∙ dagger † ddagger ‡ amalg ⨿ wr ≀ diamond ⋄ triangleleft ◁ triangleright ▷ '
         'bigtriangleup △ bigtriangledown ▽ bigcup ⋃ bigcap ⋂ bigoplus ⨁ bigotimes ⨂ bigodot ⨀ bigsqcup ⨆ '
         'biguplus ⨄ bigvee ⋁ bigwedge ⋀ coprod ∐ iint ∬ iiint ∭ oiint ∯ aleph ℵ beth ℶ gimel ℷ daleth ℸ wp ℘ '
         'angle ∠ measuredangle ∡ triangle △ checkmark ✓ therefore ∴ because ∵ lfloor ⌊ rfloor ⌋ lceil ⌈ '
         'rceil ⌉ lbrace { rbrace } vert | Vert ‖ backslash \\ imath ı jmath ȷ flat ♭ sharp ♯ natural ♮ '
         'clubsuit ♣ diamondsuit ♢ heartsuit ♡ spadesuit ♠ S § P ¶ copyright © varkappa ϰ digamma ϝ mho ℧ '
         'hslash ℏ Finv Ⅎ Game ⅁ complement ∁ ddots ⋱ vdots ⋮ colon : slash ∕ circledR ® blacksquare ■ lhd ◁ '
         'rhd ▷ unlhd ⊴ unrhd ⊵ intercal ⊺ barwedge ⊼ veebar ⊻ pitchfork ⋔ bowtie ⋈ rightarrowtail ↣ '
         'twoheadrightarrow ↠ circlearrowleft ↺ circlearrowright ↻ curvearrowleft ↶ curvearrowright ↷').split()
_TEX_SYMBOLS.update(zip(_more[::2], _more[1::2]))
del _more
_TEX_FUNCS = {"log", "ln", "exp", "sin", "cos", "tan", "max", "min", "lim", "det"}
# (relations and arrows, spaced as TeX spaces them; binary operators)
_TEX_REL = set(('leq le geq ge neq ne approx sim simeq equiv propto to rightarrow in Leftarrow Leftrightarrow '
                'Longleftarrow Longleftrightarrow Longrightarrow Rightarrow asymp cong dashv doteq geqslant gg '
                'gtrsim hookleftarrow hookrightarrow leadsto leftarrow leftrightarrow leqslant lesssim ll '
                'longleftarrow longleftrightarrow longmapsto longrightarrow mapsto mid models ncong nequiv ngeq ni '
                'nleq nmid notin nsim parallel perp prec preceq rightleftharpoons sqsubseteq sqsupseteq subset '
                'subseteq subsetneq succ succeq supset supseteq supsetneq vdash').split())
_TEX_BIN = set(('pm mp times cdot div amalg ast barwedge bullet cap cup diamond lhd odot ominus oplus oslash otimes '
                'rhd setminus smallsetminus sqcap sqcup star triangleleft triangleright unlhd unrhd uplus vee veebar '
                'wedge wr').split())
# (\mathbb, \mathcal, \mathscr, \mathfrak: Unicode's mathematical letters,
# the first capital's, small letter's and digit's code points, and the letters
# it has elsewhere)
_TEX_ALPHABETS = {
    "mathbb": (0x1D538, 0x1D552, 0x1D7D8, {"C": "ℂ", "H": "ℍ", "N": "ℕ", "P": "ℙ", "Q": "ℚ", "R": "ℝ", "Z": "ℤ"}),
    "mathcal": (0x1D49C, 0x1D4B6, None, {"B": "ℬ", "E": "ℰ", "F": "ℱ", "H": "ℋ", "I": "ℐ", "L": "ℒ", "M": "ℳ", "R": "ℛ",
                                         "e": "ℯ", "g": "ℊ", "o": "ℴ"}),
    "mathfrak": (0x1D504, 0x1D51E, None, {"C": "ℭ", "H": "ℌ", "I": "ℑ", "R": "ℜ", "Z": "ℨ"}),
}
_TEX_ALPHABETS["mathscr"] = _TEX_ALPHABETS["mathcal"]


def _tex_alphabet(s, font):
    up, low, digit, other = _TEX_ALPHABETS[font]
    out = []
    for c in s:
        if c in other:
            out.append(other[c])
        elif "A" <= c <= "Z":
            out.append(chr(up + ord(c) - 65))
        elif "a" <= c <= "z":
            out.append(chr(low + ord(c) - 97))
        elif digit and "0" <= c <= "9":
            out.append(chr(digit + ord(c) - 48))
        else:
            out.append(c)
    return "".join(out)


# (single symbols: one factor, as a letter is)
_TEX_ATOMS = {"alpha", "beta", "gamma", "delta", "epsilon", "varepsilon", "zeta", "eta", "theta", "vartheta", "iota", "kappa",
              "lambda", "mu", "nu", "xi", "pi", "varpi", "rho", "varrho", "sigma", "varsigma", "tau", "upsilon", "phi", "varphi",
              "chi", "psi", "omega", "Gamma", "Delta", "Theta", "Lambda", "Xi", "Pi", "Sigma", "Upsilon", "Phi", "Psi", "Omega",
              "infty", "partial", "nabla", "ell", "hbar", "Re", "Im", "aleph", "wp", "emptyset", "varnothing", "imath", "jmath"}
# (commands that take one argument)
_TEX_ONE_ARG = {"mathrm", "rm", "text", "textrm", "operatorname", "mathsf", "mathbf", "bf", "textbf", "boldsymbol", "mathit",
                "textit", "it", "overline", "bar", "widebar", "hat", "widehat", "tilde", "widetilde", "vec", "dot", "ddot", "check",
                "breve", "acute", "grave", "sqrt", "mathbb", "mathcal", "mathscr", "mathfrak", "mathtt"}
# What each accent draws over its letters: the character a text has for it, and its shape, in thousandths of an em about
# its middle, from its foot up (y down, as SVG's). A wide one is stretched over all its letters.
_TEX_BAR = "M-1 0L1 0L1 -50L-1 -50Z"
_TEX_ACCENTS = {
    "hat": ("\u0302", "M-170 0L0 -160L170 0L110 0L0 -105L-110 0Z"),
    "check": ("\u030c", "M-170 -160L-110 -160L0 -55L110 -160L170 -160L0 0Z"),
    "tilde": ("\u0303", "M-180 0C-170 -80 -130 -130 -80 -130C-20 -130 20 -65 80 -65C110 -65 130 -90 140 -130L180 -130"
              "C170 -50 130 0 80 0C20 0 -20 -65 -80 -65C-110 -65 -130 -40 -140 0Z"),
    "vec": ("\u20d7", "M-220 -50L110 -50L110 0L230 -70L110 -140L110 -90L-220 -90Z"),
    "breve": ("\u0306", "M-160 -140C-150 -50 -80 0 0 0C80 0 150 -50 160 -140L115 -140C105 -80 60 -50 0 -50"
              "C-60 -50 -105 -80 -115 -140Z"),
    "acute": ("\u0301", "M-60 0L40 -160L110 -160L-15 0Z"),
    "grave": ("\u0300", "M60 0L-40 -160L-110 -160L15 0Z"),
    "dot": ("\u0307", "M55 -55C55 -25 30 0 0 0C-30 0 -55 -25 -55 -55C-55 -85 -30 -110 0 -110C30 -110 55 -85 55 -55Z"),
    "ddot": ("\u0308", "M-60 -50C-60 -22 -82 0 -110 0C-138 0 -160 -22 -160 -50C-160 -78 -138 -100 -110 -100C-82 -100 -60 -78 -60 -50Z"
             "M160 -50C160 -22 138 0 110 0C82 0 60 -22 60 -50C60 -78 82 -100 110 -100C138 -100 160 -78 160 -50Z"),
}
# (what may follow a fraction without grouping it: operators and relations)
_TEX_AFTER_FRAC = set("+-=<>,;)]}|") | {"\\" + n for n in _TEX_REL | _TEX_BIN | {"right"}}
# (spacing: invisible to a fraction's neighbours, which are looked for past it)
_TEX_SPACING = {"\\" + n for n in (",", ";", ":", "!", " ", "quad", "qquad")} | {"~"}


def _tex_simple(ts, single):
    """Whether a part of an inline \\frac reads correctly beside its slash:
    factors only (letters, numbers, symbols, each perhaps with a sub- or
    superscript), and for a denominator just one; anything else (a sum, a
    product of letters in a denominator, a fraction, a function) is put in
    parentheses, so that the drawing is the same expression."""
    sig = [t for t in ts if not t.isspace()]
    atoms, i, digits = 0, 0, False
    while i < len(sig):
        t = sig[i]
        if t in ("^", "_") and atoms:
            i += 1
            if i < len(sig) and sig[i] == "{":
                depth = 0
                while i < len(sig):
                    depth += {"{": 1, "}": -1}.get(sig[i], 0)
                    i += 1
                    if depth == 0:
                        break
            else:
                i += 1
            digits = False
            continue
        if t.isdigit() or (t == "." and digits):
            atoms += not digits
            digits = True
        elif len(t) == 1 and t.isalpha() or (t.startswith("\\") and t[1:] in _TEX_ATOMS):
            atoms += 1
            digits = False
        else:
            return False
        i += 1
    return atoms == 1 if single else atoms >= 1


def _tex_text(tex):
    """The text _tex_svg draws for a TeX string, without its markup (spaces
    plain): what a reader sees.

    EXAMPLES::

        sage: from _graphics import _tex_text  # sagebrush only
        sage: _tex_text(r'\\frac{x+1}{y+1}'), _tex_text(r'\\frac{1}{2}'), _tex_text(r'\\frac{a}{bc}')  # sagebrush only
        ('(x + 1)/(y + 1)', '1/2', 'a/(bc)')
        sage: _tex_text(r'\\frac{1}{\\frac{a}{b}}'), _tex_text(r'\\frac{a}{b}c'), _tex_text(r'2\\frac{1}{3}'), _tex_text(r'-\\frac{a+b}{\\pi} + 1')  # sagebrush only
        ('1/(a/b)', '(a/b)c', '2(1/3)', '-(a + b)/π + 1')
    """
    import re
    s = re.sub(r"<[^>]*>", "", _tex_svg(tex, marks=True))
    for a, b in (("&lt;", "<"), ("&gt;", ">"), ("&amp;", "&"), ("\u2005", " "), ("\u2004", " "), ("\u200b", ""), ("\u2212", "-")):
        s = s.replace(a, b)
    return s


def _tex_tokens(s):
    out, i = [], 0
    while i < len(s):
        c = s[i]
        if c == "\\":
            j = i + 1
            if j < len(s) and s[j].isalpha():
                while j < len(s) and s[j].isalpha():
                    j += 1
                out.append(s[i:j])
                i = j
            else:
                out.append(s[i:i + 2])
                i += 2
        else:
            out.append(c)
            i += 1
    return out


def _tex_svg(tex, marks=False):
    """A TeX math string (matplotlib's mathtext subset) as SVG tspans:
    italic letters, symbols, sub- and superscripts, \\overline, \\mathrm,
    \\mathbf, \\frac and \\sqrt (inline)."""
    toks = _tex_tokens(tex)
    pos = [0]

    def group():
        # the next argument: {...} or one token (spaces before it skipped,
        # as TeX does: \\hat x is x with a hat)
        while pos[0] < len(toks) and toks[pos[0]].isspace():
            pos[0] += 1
        if pos[0] >= len(toks):
            return []
        t = toks[pos[0]]
        pos[0] += 1
        if t != "{":
            # (a command with arguments takes them along: x^\\frac12 is x to
            # the 1/2, not x^\\frac then 12)
            n = 2 if t == "\\frac" else 1 if t[1:] in _TEX_ONE_ARG and t.startswith("\\") else 0
            out = [t]
            for _ in range(n):
                out += ["{"] + group() + ["}"]
            return out
        depth, start = 1, pos[0]
        while pos[0] < len(toks) and depth:
            if toks[pos[0]] == "{":
                depth += 1
            elif toks[pos[0]] == "}":
                depth -= 1
            pos[0] += 1
        return toks[start:pos[0] - 1]

    def render(ts, style, nested=True):
        # (a group's contents: {...}, a style, a script, an accent.  There a
        # fraction cannot see its neighbours, so it is always grouped:
        # 2{\\frac{1}{3}} is 2(1/3), {\\frac{a}{b}}^2 is (a/b)^2, the correctness review's
        # CORR-578-1; a fraction's own parts are judged by _tex_simple)
        style = dict(style, nested=nested)
        sub = list(ts)
        save = pos[0]
        nonlocal_toks = toks[:]
        toks[:] = sub
        pos[0] = 0
        out = run(style)
        toks[:] = nonlocal_toks
        pos[0] = save
        return out

    def piece(text, style):
        if not text:
            return ""
        if style.get("font") in _TEX_ALPHABETS:
            text = _tex_alphabet(text, style["font"])
        attrs = ' font-family="monospace"' if style.get("font") == "mathtt" else ""
        if style.get("it"):
            attrs += ' font-style="italic"'
        if style.get("bf"):
            attrs += ' font-weight="bold"'
        return "<tspan%s>%s</tspan>" % (attrs, _esc(text)) if attrs else _esc(text)

    def run(style):
        out = []
        while pos[0] < len(toks):
            t = toks[pos[0]]
            pos[0] += 1
            if t in ("^", "_"):
                arg = group()
                up = t == "^"
                inner = render(arg, style)
                # (the shift in the script's own size, back in the base size)
                out.append('<tspan font-size="70%%" dy="%s">%s</tspan><tspan dy="%s">\u200b</tspan>' % (
                    "-0.55em" if up else "0.35em", inner, "0.385em" if up else "-0.245em"))
            elif t == "{":
                pos[0] -= 1
                out.append(render(group(), style))
            elif t == "}":
                continue
            elif t == "~":
                out.append("\u00a0")
            elif t.isspace():
                continue
            elif t.startswith("\\"):
                name = t[1:]
                if name in ("mathrm", "rm", "text", "textrm", "operatorname", "mathsf"):
                    out.append(render(group(), dict(style, it=False)))
                elif name in ("mathbf", "bf", "textbf", "boldsymbol"):
                    out.append(render(group(), dict(style, bf=True)))
                elif name in ("mathit", "textit", "it"):
                    out.append(render(group(), dict(style, it=True)))
                elif name in ("mathbb", "mathcal", "mathscr", "mathfrak", "mathtt"):
                    out.append(render(group(), dict(style, it=False, font=name)))
                elif name in ("overline", "bar", "widebar"):
                    # (one line over all of it, its signs and scripts too: \overline{x+y} is not \bar{x} + \bar{y})
                    out.append('<tspan data-over="%s" data-wide="1">%s</tspan>' % (_TEX_BAR, render(group(), style)))
                elif name in _TEX_ACCENTS or name in ("widehat", "widetilde"):
                    # (drawn by _pdf.draw_marks: a combining character runs into a capital or a bar, or is a box)
                    mark, shape = _TEX_ACCENTS[name.removeprefix("wide")]
                    inner = render(group(), style)
                    out.append(inner + mark if marks else '<tspan data-over="%s"%s>%s</tspan>' % (
                        shape, ' data-wide="1"' if name.startswith("wide") else "", inner))
                elif name == "frac":
                    # inline, as a/b, grouped wherever a slash alone would
                    # read as another expression (the correctness review's CORR-578-1:
                    # \\frac{x+1}{y+1} was drawn x + 1/y + 1)
                    na, nb = group(), group()
                    a, b = render(na, style, False), render(nb, style, False)
                    if not _tex_simple(na, False):
                        a = "(" + a + ")"
                    if not _tex_simple(nb, True):
                        b = "(" + b + ")"
                    f = "%s/%s" % (a, b)
                    # (and the whole fraction grouped when a factor or a
                    # script is next to it: 2\\frac{1}{3} is 2(1/3), not 21/3)
                    # (spacing skipped on both sides: 1/\\,\\frac{a}{b} is
                    # 1/(a/b), the correctness review's CORR-578-1)
                    rest = [t for t in toks[pos[0]:] if not t.isspace() and t not in _TEX_SPACING]
                    import re
                    before = re.sub(r"<[^>]*>", "", "".join(out)).rstrip("\u200b\u2009\u2005\u2003\u00a0 ")
                    if style.get("nested") or (rest and rest[0] not in _TEX_AFTER_FRAC) or (before and (before[-1].isalnum() or before[-1] in ")]/.")):
                        f = "(" + f + ")"
                    out.append(f)
                elif name == "sqrt":
                    out.append("√(" + render(group(), style) + ")")
                elif name in ("left", "right", "big", "Big", "bigg", "Bigg", "displaystyle", "textstyle", "limits"):
                    continue
                elif name in _TEX_FUNCS:
                    out.append(piece(name, dict(style, it=False)))
                elif name in _TEX_REL:
                    out.append("\u2004%s\u2004" % _TEX_SYMBOLS[name])
                elif name in _TEX_BIN:
                    out.append("\u2005%s\u2005" % _TEX_SYMBOLS[name])
                elif name in _TEX_SYMBOLS:
                    out.append(piece(_TEX_SYMBOLS[name], dict(style, it=style.get("it") and name[:1].islower() and name in (
                        "alpha", "beta", "gamma", "delta", "epsilon", "varepsilon", "zeta", "eta", "theta", "vartheta", "iota",
                        "kappa", "lambda", "mu", "nu", "xi", "pi", "rho", "sigma", "tau", "upsilon", "phi", "varphi", "chi",
                        "psi", "omega"))))
                else:
                    out.append(piece(name, style))
            elif t in "=<>":
                out.append("\u2004%s\u2004" % _esc(t))  # (relations: spaced, as in TeX)
            elif t in "+-" and out and not out[-1].endswith(("(", "[", "\u2004", "\u2005")):
                out.append("\u2005%s\u2005" % ("\u2212" if t == "-" else t))  # (binary operators)
            elif t == "-":
                out.append("\u2212")
            else:
                out.append(piece(t, dict(style, it=style.get("it") and t.isalpha())))
        return "".join(out)

    return run({"it": True})


def _kept(t, first=True, last=True):
    """Escaped text t with the spaces an SVG text drops kept, as no-break spaces: runs of them, and those at the
    text's start (first) and end (last). Matplotlib draws every space written; an SVG text collapses a run to one
    and drops them at its ends (#13693). A single space within the text is left as it is."""
    if "  " not in t and not (first and t.startswith(" ")) and not (last and t.endswith(" ")):
        return t
    import re
    n = len(t)
    return re.sub(r" +", lambda m: m.group() if len(m.group()) == 1 and (m.start() or not first)
                  and (m.end() < n or not last) else "\u00a0" * len(m.group()), t)


_BOLD = ' font-weight="bold"'


def _rich(s, bold=False):
    """Text for SVG, its $...$ parts typeset (as matplotlib does), the spaces outside them all kept (in one line:
    several lines in one SVG text, a title's, are drawn as one line, where kept spaces would widen it past
    matplotlib's lines). bold: for a bold text, whose $...$ parts keep the regular weight, as matplotlib's mathtext."""
    s = str(s)
    _kept = globals()["_kept"] if "\n" not in s else (lambda t, first=True, last=True: t)
    if "$" not in s:
        return _kept(_esc(s))
    parts, out, i = [], [], 0
    # split on unescaped $
    buf, math = "", False
    while i < len(s):
        c = s[i]
        if c == "\\" and i + 1 < len(s) and s[i + 1] == "$":
            buf += "$" if not math else "\\$"
            i += 2
            continue
        if c == "$":
            parts.append((buf, math))
            buf, math = "", not math
        else:
            buf += c
        i += 1
    if math:  # an unbalanced $: plain text
        return _kept(_esc(s))
    parts.append((buf, False))
    for k, (text, m) in enumerate(parts):
        out.append(('<tspan font-weight="normal">%s</tspan>' % _tex_svg(text) if bold and text else _tex_svg(text)) if m
                   else _kept(_esc(text), k == 0, k == len(parts) - 1))
    return "".join(out)


def _num(v, step=None):
    """A tick label: as short as the tick spacing allows."""
    if v == 0:
        return "0"
    a = abs(v)
    if a >= 1e6 or a < 1e-4:
        s = "%.3g" % v
        m, _, ex = s.partition("e")
        return m + "e" + str(int(ex)) if ex else s
    if step is not None and step > 0:
        d = 0  # as many decimals as the step needs (0.25 -> 2)
        while d < 12 and abs(step * 10 ** d - round(step * 10 ** d)) > 1e-6 * step * 10 ** d:
            d += 1
        s = "%.*f" % (d, v)
    else:
        s = "%.6g" % v
    if "." in s and "e" not in s:
        s = s.rstrip("0").rstrip(".")
    return "0" if s in ("-0", "") else s


def nice_ticks(lo, hi, target=6):
    """Round tick positions covering [lo, hi], about `target` of them."""
    if hi <= lo:
        return [lo], 1.0
    raw = (hi - lo) / target
    mag = 10 ** math.floor(math.log10(raw))
    step = mag
    for m in (1, 2, 2.5, 5, 10):
        if m * mag >= raw:
            step = m * mag
            break
    first = math.ceil(lo / step - 1e-9)
    ticks = []
    k = first
    # (12 decimals, or more for a step below 1e-9: 12 alone merges the ticks of a step below 1e-11, 2e-12 and 2.5e-12
    #  both 2e-12)
    digits = max(12, 3 - math.floor(math.log10(step)))
    while k * step <= hi + step * 1e-9:
        ticks.append(round(k * step, digits))
        k += 1
    return ticks, step


# ------------------------------------------------------------------ primitives

class _PrimitiveOptions(dict):
    """A primitive's options: a dict, and callable as Sage's options()
    method is (a copy: P[0].options()['fontsize'])."""

    def __call__(self):
        return dict(self)


class Primitive:
    """A drawable with data coordinates and options."""
    kind = "primitive"

    def __init__(self, **options):
        self.options = _PrimitiveOptions(options)

    def bbox(self):  # (xmin, xmax, ymin, ymax) of finite data, or None
        return None

    def legend(self):
        return self.options.get("legend_label") or self.options.get("label")

    def __repr__(self):
        return "%s defined by %d points" % (type(self).__name__, len(getattr(self, "xs", ())))


def _no_none(vals):
    for v in vals:
        if v is None:
            return False
    return True


def _bbox(xs, ys):
    if type(xs) is list and type(ys) is list and len(xs) == len(ys) and _no_none(xs) and _no_none(ys):
        # (no point missing: min and max of the lists themselves, the same values as the loop's below, NaN and
        # order as they come, without its pairs; a plot's ranges ask for each line's box several times)
        return (min(xs), max(xs), min(ys), max(ys)) if xs else None
    fx = [x for x, y in zip(xs, ys) if x is not None and y is not None]
    fy = [y for x, y in zip(xs, ys) if x is not None and y is not None]
    if not fx:
        return None
    return (min(fx), max(fx), min(fy), max(fy))


def _coords(points):
    xs, ys = [], []
    for p in points:
        if p is None:
            xs.append(None)
            ys.append(None)
            continue
        x, y = p
        xs.append(_finite(x))
        ys.append(_finite(y))
    return xs, ys


# (matplotlib's default zorder of each kind of artist, for a panel where one was given: an image 0; a patch, a
# scatter's points, bars and a quiver 1; a line and a line collection 2; a text 3)
_Z_DEFAULT = {"image": 0, "table": 0, "points": 1, "polygon": 1, "bars": 1, "patches": 1, "quiver": 1, "arrow": 1, "line": 2,
              "segments": 2, "axline": 2, "text": 3}


def _z_of(p):
    # (_z_line: a line's markers alone, or errorbar's data line, at a line's zorder and not its kind's)
    z = p.options.get("zorder")
    return z if z is not None else getattr(p, "_z_line", None) or _Z_DEFAULT.get(p.kind, 2)


def _z_order(prims, always=False):
    """The order a panel's primitives are drawn in: as they were added, or, when one has a zorder given (its
    "zorder" option), by zorder, matplotlib's default for the others (_Z_DEFAULT), ties as added."""
    if not always and not any(p.options.get("zorder") is not None for p in prims):
        return prims
    return sorted(prims, key=_z_of)


class _GridAt:
    """a panel's grid lines, drawn among its primitives at a zorder"""
    kind = "grid"

    def __init__(self, svg, z):
        self._svg, self.options = svg, {"zorder": z}

    def svg(self, P):
        return self._svg


class Line(Primitive):
    """A polyline; None entries (or non-finite values) break it into pieces."""
    kind = "line"

    def __init__(self, xs, ys, **options):
        super().__init__(**options)
        # (the coordinates as given, an infinity or NaN kept, as Sage's
        # xdata and ydata are; drawn without the non-finite ones)
        self._xdata, self._ydata = list(xs), list(ys)
        self.xs = [_finite(x) for x in self._xdata]
        self.ys = [_finite(y) for y in self._ydata]

    @property
    def xdata(self):
        """The x coordinates (Sage's Line.xdata)."""
        return self._xdata

    @property
    def ydata(self):
        """The y coordinates (Sage's Line.ydata)."""
        return self._ydata

    def _minmax(self):
        """Sage's extent of the line: Python's min and max of its
        coordinates (a NaN is passed over unless it comes first, and an
        infinity counts), or None."""
        xs = [x for x in self._xdata if x is not None]
        ys = [y for y in self._ydata if y is not None]
        if not xs or not ys:
            return None
        return (min(xs), max(xs), min(ys), max(ys))

    def bbox(self):
        # (data_box: the data limits it adds, not its points' (a collection's corners, as matplotlib's hlines adds
        # them); "none" for none)
        d = self.options.get("data_box")
        if d is not None:
            return None if d == "none" else d
        return _bbox(self.xs, self.ys)

    def svg(self, P):
        o = self.options
        parts, pen, f = [], False, _fmt
        sx, sy = _mapped_text(P, self.xs, self.ys)
        if sx is not None:
            # (the pen down after a point drawn, up after one left out, as below)
            parts = [("M" if q is None else "L") + a + " " + b for q, a, b in zip([None] + sx, sx, sy) if a is not None]
        else:
            for p in P.map_all(self.xs, self.ys) if hasattr(P, "map_all") else [P.map(x, y) for x, y in zip(self.xs, self.ys)]:
                if p is None:
                    pen = False
                    continue
                parts.append(("L" if pen else "M") + f(p[0]) + " " + f(p[1]))
                pen = True
        color = to_color(o.get("color"), "#1f77b4")
        out = ""
        if parts:
            dash = o.get("dash") or DASHES.get(o.get("linestyle", "-"), None)
            out = '<path d="%s" fill="none" stroke="%s" stroke-width="%s" stroke-linejoin="round" stroke-linecap="%s"%s%s/>' % (
                "".join(parts), _esc(color), _fmt_width(o.get("thickness", 1.5)), o.get("cap", "round"),
                ' stroke-dasharray="%s"' % dash if dash else "",
                ' stroke-opacity="%s"' % _fmt_alpha(o["alpha"]) if o.get("alpha") is not None else "")
        if o.get("marker"):
            if o.get("later") is not None and float(o.get("markersize", 3.5) or 0) > 0:
                # (what matplotlib refuses when it draws the markers, of a size above 0: a step line's markevery)
                raise o["later"][0](*o["later"][1:])
            # (a step line's markers at its data points, not its steps' corners)
            mx, my = getattr(self, "marker_xs", None), getattr(self, "marker_ys", None)
            # (the markers' face and edge as plot was given them, mfc= and mec=: matplotlib's)
            face, edge = _marker_colors(o, color)
            out += _markers(P, self.xs if mx is None else mx, self.ys if my is None else my, o.get("marker"),
                            o.get("markersize", 3.5), face, o.get("alpha"),
                            None, edge, o.get("marker_edge_width"), _line_stroke(o, edge))
        return out

    def describe(self):
        n = sum(1 for x, y in zip(self.xs, self.ys) if x is not None and y is not None)
        return "line%s through %d points" % (_label(self), n)


class Points(Primitive):
    kind = "points"
    # (a callable run before the points are drawn, or None: matplotlib's scatter, to read back the arrays its getters
    # return)
    _refresh = None

    def __init__(self, xs, ys, **options):
        super().__init__(**options)
        # (the coordinates as given, infinities kept, as Sage's xdata and
        # ydata; drawn without the non-finite ones)
        self._xdata, self._ydata = [_raw_float(x) for x in xs], [_raw_float(y) for y in ys]
        self.xs = [_finite(x) for x in self._xdata]
        self.ys = [_finite(y) for y in self._ydata]

    @property
    def xdata(self):
        """The x coordinates (Sage's xdata)."""
        return self._xdata

    @property
    def ydata(self):
        """The y coordinates (Sage's ydata)."""
        return self._ydata

    def bbox(self):
        return _bbox(self.xs, self.ys)

    def svg(self, P):
        if self._refresh is not None:
            self._refresh()
        o = self.options
        if o.get("late") is not None:
            # (colors read when drawn: scatter's alpha per point, from a buffer that may change before)
            o = dict(o, **o["late"]())
        if o.get("later") is not None and float(o.get("size", 3.5) or 0) > 0:
            # (what matplotlib refuses when it draws the markers, of a size above 0: a step line's markevery)
            raise o["later"][0](*o["later"][1:])
        r = o.get("size", 3.5)
        sz = o.get("sizes")
        r0 = r if sz is None else sz[0] if len(sz) == 1 else 0.0
        if o.get("finite_size") and not math.isfinite(r0):
            # (scatter's, where it asks (finite_size): as matplotlib's drawing refuses its one marker size when it
            # isn't finite or is negative (a NaN radius here))
            raise ValueError("a marker size must be finite and not negative, not %r" % (r0,))
        # (a step line's markers at its data points, not its steps' corners)
        mx, my = getattr(self, "marker_xs", None), getattr(self, "marker_ys", None)
        face, edge = _marker_colors(o, to_color(o.get("color"), "#1f77b4"))
        return _markers(P, self.xs if mx is None else mx, self.ys if my is None else my, o.get("marker", "o"), o.get("size", 3.5),
                        o.get("colors") or face, o.get("alpha"),
                        o.get("sizes"), edge or _edge_css(o.get("edgecolor")),
                        o.get("marker_edge_width", o.get("linewidth")), _line_stroke(o, edge))

    def describe(self):
        # (scatter's points left out (its count option) not counted, though they keep their places in the lists)
        n = self.options.get("count", len(self.xs))
        return "%d point%s%s" % (n, "" if n == 1 else "s", _label(self))


def _edge_css(edge):
    """a markers' edge color as drawn: one, or a list of one per point"""
    if not isinstance(edge, list):
        return to_color(edge)
    seen = {}  # (each color converted once)
    try:
        return [seen[e] if e in seen else seen.setdefault(e, to_color(e)) for e in edge]
    except TypeError:  # (one that isn't hashable)
        return [to_color(e) for e in edge]


def _markers(P, xs, ys, marker, r, color, alpha, sizes=None, edge=None, ew=None, line_stroke=None):
    # (ew: the edge's width, matplotlib's linewidths; 0.8 unless given; edge one color, or a list of one per point;
    # every list (colors, sizes, edges, widths) read at the point's own index, cycled, a point left out (no position)
    # keeping its place, as matplotlib draws a collection's masked points)
    # (a marker of lines alone is stroked in that width too, once given)
    # (colors, edges or widths one per point but all the same: that one, so that the loops below can share its text)
    if marker != ",":
        color, edge, ew = [v[0] if isinstance(v, list) and v and v[0] is not None and v.count(v[0]) == len(v) else v
                           for v in (color, edge, ew)]
    widths = isinstance(ew, list)
    given = ew is not None
    ew = [abs(w) for w in ew] if widths else 0.8 if ew is None else abs(ew)
    out = []
    many = isinstance(color, list)
    if marker != "," and sizes is None and isinstance(r, (int, float)) and not math.isfinite(r):
        return ""  # (markers of a NaN or infinite size: not drawn, as matplotlib draws none)
    # (an edge color per point, scatter's edgecolors as a list: each marker drawn on its own, cycling them; an empty
    # list no edge)
    edges = edge if isinstance(edge, list) else None
    plain = not many and edges is None and not widths and sizes is None and marker in (
        ",", "o", ".", None, True, "circle", "s", "square")
    # (circles: their centers' text in one loop, _mapped_text, where it applies)
    sx, sy = _mapped_text(P, xs, ys) if plain and marker not in (",", "s", "square") else (None, None)
    pts = None if sx is not None else P.map_all(xs, ys) if hasattr(P, "map_all") else [P.map(x, y) for x, y in zip(xs, ys)]
    if plain:
        # (the markers a plot of many points uses, each the same text as
        # _marker's, built from the parts all the points share)
        f, c = _fmt, _esc(color)
        st = ' stroke="%s" stroke-width="%s"' % (_esc(edge), "%g" % ew) if edge and 0 < ew < math.inf else ""
        if marker == ",":
            # (one path of whole pixels, numbered: the pixel a point is in, as
            # _marker's; translucent, the pixels k points are in drawn with
            # the alpha of k layers, 1 - (1 - alpha)^k, as matplotlib draws
            # each point over the others)
            u, d = _PIXEL, []
            for p in pts:
                if p is not None:
                    d.append("M" + str(math.floor(p[0] / u + 1e-6)) + " " + str(math.floor(p[1] / u + 1e-6)))
            a, c = (alpha, c) if alpha is not None else _css_alpha(color)
            if d and a is not None:
                count = {}
                for k in d:
                    count[k] = count.get(k, 0) + 1
                layers = {}
                for k, n in count.items():
                    layers.setdefault(n, []).append(k)
                for n in sorted(layers):
                    k = _agg_layers(a, n)
                    if k > 0:
                        out.append('<path transform="scale(%.9g)" fill="%s" fill-opacity="%.6g" d="%s"/>' % (
                            u, c, k, "h1v1h-1z".join(layers[n]) + "h1v1h-1z"))
            elif d:
                out.append('<path transform="scale(%.9g)" fill="%s" d="%s"/>' % (u, c, "h1v1h-1z".join(d) + "h1v1h-1z"))
        elif marker in ("s", "square"):
            tail = '" width="%s" height="%s" fill="%s"%s/>' % (f(2 * r), f(2 * r), c, st)
            for p in pts:
                if p is not None:
                    out.append('<rect x="' + f(p[0] - r) + '" y="' + f(p[1] - r) + tail)
        else:
            # (a '.' at least a unit across, but none at size 0, as matplotlib's)
            tail = '" r="%s" fill="%s"%s/>' % (f(max(1.0, r * 0.45) if r > 0 else 0.0) if marker == "." else f(r), c, st)
            if sx is not None:
                for a, b in zip(sx, sy):
                    if a is not None:
                        out.append('<circle cx="' + a + '" cy="' + b + tail)
            else:
                for p in pts:
                    if p is not None:
                        out.append('<circle cx="' + f(p[0]) + '" cy="' + f(p[1]) + tail)
    else:
        for i, p in enumerate(pts):
            if p is None:
                continue
            rr = sizes[i] if sizes is not None else r
            if marker != "," and isinstance(rr, (int, float)) and not math.isfinite(rr):
                continue  # (a NaN or infinite size: not drawn)
            c = color[i % len(color)] if many else color
            if c is None:  # (a point whose color is masked: not drawn, edge and all, as matplotlib's)
                continue
            e = (edges[i % len(edges)] if edges else None) if edges is not None else edge
            out.append(_marker(marker, p[0], p[1], rr, c, e, ew[i % len(ew)] if widths else ew, line_stroke, given))
    if not out:
        return ""
    return "<g%s>%s</g>" % (_alpha_each(alpha), "".join(out))


def _css_alpha(css):
    """(alpha, the opaque color, escaped) of a CSS color that carries its own
    alpha, rgba(r, g, b, a), #rrggbbaa or #rgba; (None, the color, escaped) of any
    other (a pixel marker's color: its alpha is the layers' alpha, as
    alpha= would be)"""
    s = str(css).strip()
    try:
        if s.startswith("rgba(") and s.endswith(")"):
            r, g, b, a = [v.strip() for v in s[5:-1].split(",")]
            a = float(a)
            if a < 1:
                return a, _esc("rgb(%s, %s, %s)" % (r, g, b))
        elif s.startswith("#") and len(s) == 9:
            a = int(s[7:9], 16) / 255.0
            if a < 1:
                return a, _esc(s[:7])
        elif s.startswith("#") and len(s) == 5:
            a = int(s[4] * 2, 16) / 255.0
            if a < 1:
                return a, _esc("#" + s[1] * 2 + s[2] * 2 + s[3] * 2)
    except ValueError:
        pass
    return None, _esc(s)


def _agg_byte(alpha):
    """An alpha as matplotlib's renderer draws it: a byte, int(a * 255 + 0.5)"""
    return max(0, min(255, int(float(alpha) * 255 + 0.5)))


def _agg_layers(alpha, n):
    """The opacity of n layers of one alpha drawn over each other as
    matplotlib's renderer blends them, a byte at a time with integer steps
    (p = ((c - p) * a + p * 256) >> 8, from white toward black): 0 when the
    alpha's byte is 0, as nothing is drawn"""
    a = _agg_byte(alpha)
    if a == 0:
        return 0.0
    if a == 255:
        return 1.0
    p = 255
    for _ in range(n):
        q = p * 256 - p * a
        p = q >> 8
    return 1 - p / 255.0


# Whether the SVG drawn is for the PDF writer (for_pdf).
_FOR_PDF = False


def for_pdf(on):
    """Sets whether an SVG is drawn for the PDF writer; returns what it was.
    Alphas are then as given, not the renderer's byte, as matplotlib's PDF
    writer has them (0.001 is not 0 there)."""
    global _FOR_PDF
    old, _FOR_PDF = _FOR_PDF, on
    return old


def _alpha_each(alpha):
    """A group's alpha as matplotlib applies it: to each shape in it on its
    own, its face and its edge (so where shapes, or an edge and its face,
    overlap, the color builds up), not once to the group drawn whole; the
    alpha its renderer's byte (so 0.004 is 1/255, never 0, and 0.001 is 0)"""
    if alpha is None:
        return ""
    a = _fmt_alpha(max(0.0, min(1.0, float(alpha)))) if _FOR_PDF else "%.6g" % (_agg_byte(alpha) / 255.0)
    return ' fill-opacity="%s" stroke-opacity="%s"' % (a, a)


# The size of one pixel of the picture being drawn, in SVG units (100 to the
# inch): 1 for an SVG, 100 / dpi while savefig draws a PNG (pixel_size).
_PIXEL = 1.0


def pixel_size(u):
    """Sets the size of a pixel of the picture being drawn, in SVG units, for
    matplotlib's pixel marker ','; returns the size it had."""
    global _PIXEL
    old, _PIXEL = _PIXEL, float(u)
    return old


def _marker_colors(o, color):
    """a line's or markers' marker face and edge, as plot or a Line2D was given them (mfc, mec): 'auto', a None
    marker_face/marker_edge with its _auto flag, is the line's color as it is now; none given, the color and no
    edge"""
    face = o.get("marker_face") or color
    edge = o.get("marker_edge")
    if edge is None and o.get("marker_edge_auto"):
        edge = color
    return face, edge


def _line_stroke(o, edge):
    """a marker of lines alone stroked in the edge color and width given (plot's or a Line2D's mec and mew), or
    None (the default stroke)"""
    if edge is None and o.get("marker_edge_width") is None:
        return None
    return (edge, o.get("marker_edge_width", 1.0))


def _swatch_marker(p, m, x, y, r):
    """a legend swatch's marker for p: its face the marker face color a Line2D was given (else the line's color),
    its edge the marker edge color given, of its width; the artist's alpha replaces the colors' own, as
    matplotlib's"""
    o = p.options
    if not r:
        return ""  # (a marker of size 0: none drawn, as matplotlib's)
    face, edge = _marker_colors(o, to_color(o.get("color"), "#1f77b4"))
    al = o.get("alpha")
    if al is not None:
        face, edge = _without_alpha(face), _without_alpha(edge) if edge else edge
    # (scatter's edge width, the first point's: a marker of lines is stroked in it)
    lw = o.get("linewidth")
    lw = (lw[0] if lw else None) if isinstance(lw, list) else lw
    if lw is not None and (m in ("+", "x", "_", "|") or m in _TRI_ARMS) and p.kind == "points" and "marker_edge_width" not in o:
        s = _marker(m, x, y, r, face, edge, abs(lw), None, True)
    else:
        s = _marker(m, x, y, r, face, edge, o.get("marker_edge_width", 0.8), _line_stroke(o, edge))
    return s if al is None else '<g opacity="%s">%s</g>' % (_fmt(al), s)


_CARETS = {"caretleftbase": [(0, 0.5), (-0.75, 0), (0, -0.5)], "caretrightbase": [(0, -0.5), (0.75, 0), (0, 0.5)],
           "caretupbase": [(0.5, 0), (0, 0.75), (-0.5, 0)], "caretdownbase": [(-0.5, 0), (0, -0.75), (0.5, 0)]}


# (matplotlib's tick-like markers '1' to '4', three lines from the center, and its polygons, y up, in units of half the
# marker's size, from Matplotlib 3.11.1's markers.py (matplotlib License; NOTICE.md))
_TRI_ARMS = {"1": [(0, -1), (0.8, 0.5), (-0.8, 0.5)], "2": [(0, 1), (-0.8, -0.5), (0.8, -0.5)],
             "3": [(-1, 0), (0.5, -0.8), (0.5, 0.8)], "4": [(1, 0), (-0.5, 0.8), (-0.5, -0.8)]}


def _marker_polygon(m):
    """the vertices of matplotlib's pentagon, hexagons, octagon, filled plus and filled x; None for another marker"""
    if m in ("p", "h", "H", "8"):
        n, turn = {"p": (5, 0), "h": (6, 0), "H": (6, 30), "8": (8, 22.5)}[m]
        at = [math.radians(90 + turn + 360 * k / n) for k in range(n)]
        return [(math.cos(a), math.sin(a)) for a in at]
    if m == "P":
        return [(a / 3, b / 3) for a, b in ((-1, -3), (1, -3), (1, -1), (3, -1), (3, 1), (1, 1), (1, 3), (-1, 3), (-1, 1),
                                            (-3, 1), (-3, -1), (-1, -1))]
    if m == "X":
        return [(a / 2, b / 2) for a, b in ((-1, -2), (0, -1), (1, -2), (2, -1), (1, 0), (2, 1), (1, 2), (0, 1), (-1, 2),
                                            (-2, 1), (-1, 0), (-2, -1))]
    return None


def _marker(m, x, y, r, color, edge=None, ew=0.8, line_stroke=None, ew_given=False):
    """one marker; line_stroke, (color, width): a marker of lines alone ('+', 'x', '_', '|') stroked in it, as
    matplotlib strokes those in the marker's edge color and width (a width of 0 draws nothing); ew_given: one stroked
    in its color, ew wide (scatter's linewidths)"""
    if not math.isfinite(ew):
        ew = 0.0  # (no stroke: matplotlib writes inf or nan, which is no SVG width)
    if ew_given and line_stroke is None and (m in ("+", "x", "_", "|") or m in _TRI_ARMS):
        line_stroke = (color, ew)
    c = _esc(color)
    if m in ("None", "none", "", " "):
        return ""
    if line_stroke is not None and (m in ("+", "x", "_", "|") or m in _TRI_ARMS):
        if not line_stroke[1] or not line_stroke[0]:
            return ""
        c = _esc(line_stroke[0])
    if m == ",":
        # matplotlib's pixel marker: the one pixel of the picture that the point
        # is in, whatever the marker's size, and filled whole: its edges are on
        # the pixel's edges, written in full (at 300 dpi a pixel is 1/3 unit).
        # A point on a pixels' edge (the centre of a pixel at 100 dpi, drawn at
        # 200) takes the pixel after it, the same for each such point, also when
        # rounding put it a hair before the edge.
        u = _PIXEL
        return '<rect x="%.9g" y="%.9g" width="%.9g" height="%.9g" fill="%s"/>' % (
            math.floor(x / u + 1e-6) * u, math.floor(y / u + 1e-6) * u, u, u, c)
    st = ' stroke="%s" stroke-width="%s"' % (_esc(edge), "%g" % ew) if edge and ew > 0 else ""
    X, Y, R = _fmt(x), _fmt(y), _fmt(r)
    if m in ("o", ".", None, True, "circle"):
        if m == ".":
            R = _fmt(max(1.0, r * 0.45) if r > 0 else 0.0)
        return '<circle cx="%s" cy="%s" r="%s" fill="%s"%s/>' % (X, Y, R, c, st)
    if m in ("s", "square"):
        return '<rect x="%s" y="%s" width="%s" height="%s" fill="%s"%s/>' % (
            _fmt(x - r), _fmt(y - r), _fmt(2 * r), _fmt(2 * r), c, st)
    if m in _CARETS:
        # (matplotlib's caret markers at their base (CARETLEFTBASE and the others): an open caret, stroked, its
        # vertices in units of the marker's size, y up)
        d = "M" + "L".join("%s %s" % (_fmt(x + 2 * r * a), _fmt(y - 2 * r * b)) for a, b in _CARETS[m])
        return '<path d="%s" stroke="%s" stroke-width="%s" fill="none"/>' % (d, c, "%g" % ew)
    if m in ("_", "|"):
        d = "M%s %sH%s" % (_fmt(x - r), Y, _fmt(x + r)) if m == "_" else "M%s %sV%s" % (X, _fmt(y - r), _fmt(y + r))
        return '<path d="%s" stroke="%s" stroke-width="%s" fill="none"/>' % (d, c, "%g" % line_stroke[1] if line_stroke else "1.2")
    if m in _TRI_ARMS:
        d = "".join("M%s %sL%s %s" % (X, Y, _fmt(x + r * a), _fmt(y - r * b)) for a, b in _TRI_ARMS[m])
        return '<path d="%s" stroke="%s" stroke-width="%s" fill="none"/>' % (d, c, "%g" % line_stroke[1] if line_stroke else "1.39")
    if m in ("+", "x"):
        if m == "+":
            d = "M%s %sH%sM%s %sV%s" % (_fmt(x - r), Y, _fmt(x + r), X, _fmt(y - r), _fmt(y + r))
        else:
            d = "M%s %sL%s %sM%s %sL%s %s" % (_fmt(x - r), _fmt(y - r), _fmt(x + r), _fmt(y + r),
                                            _fmt(x - r), _fmt(y + r), _fmt(x + r), _fmt(y - r))
        return '<path d="%s" stroke="%s" stroke-width="%s" fill="none"/>' % (d, c, "%g" % line_stroke[1] if line_stroke else "1.5")
    shapes = {"^": [(0, -1.2), (1.05, 0.6), (-1.05, 0.6)], "v": [(0, 1.2), (1.05, -0.6), (-1.05, -0.6)],
              "D": [(0, -1.2), (1.2, 0), (0, 1.2), (-1.2, 0)], "d": [(0, -1.2), (0.8, 0), (0, 1.2), (-0.8, 0)],
              "<": [(-1.2, 0), (0.6, -1.05), (0.6, 1.05)], ">": [(1.2, 0), (-0.6, -1.05), (-0.6, 1.05)]}
    if m == "*":
        pts = []
        for k in range(10):
            a = math.pi / 2 + k * math.pi / 5
            rad = 1.4 if k % 2 == 0 else 0.6
            pts.append((rad * math.cos(a), -rad * math.sin(a)))
    else:
        pts = _marker_polygon(m)
        pts = shapes.get(m, shapes["D"]) if pts is None else [(a, -b) for a, b in pts]
    d = "M" + "L".join("%s %s" % (_fmt(x + r * a), _fmt(y + r * b)) for a, b in pts) + "Z"
    return '<path d="%s" fill="%s"%s/>' % (d, c, st)


def _dash_attrs(o, dash):
    """an outline's dashes as SVG attributes, with the offset they start at"""
    if not dash:
        return ""
    return ' stroke-dasharray="%s"' % dash + (
        ' stroke-dashoffset="%s"' % _fmt(o["dash_offset"]) if o.get("dash_offset") else "")


class Polygon(Primitive):
    kind = "polygon"

    def __init__(self, xs, ys, **options):
        super().__init__(**options)
        # (the coordinates as given, infinities kept, as Sage's xdata and
        # ydata; drawn without the non-finite ones)
        self._xdata, self._ydata = [_raw_float(x) for x in xs], [_raw_float(y) for y in ys]
        self.xs = [_finite(x) for x in self._xdata]
        self.ys = [_finite(y) for y in self._ydata]

    @property
    def xdata(self):
        """The x coordinates (Sage's xdata)."""
        return self._xdata

    @property
    def ydata(self):
        """The y coordinates (Sage's ydata)."""
        return self._ydata

    def bbox(self):
        # (a fill_between's data limits are its data's, not its polygons' crossing points: given with it)
        if "data_bbox" in self.options:
            return self.options["data_bbox"]
        return _bbox(self.xs, self.ys)

    def rings(self):
        """Each closed outline's (xs, ys): one, unless the polygon was made of several (options["rings"], each
        outline's first index in xs and ys, as a fill_between's regions)"""
        starts = self.options.get("rings")
        if starts is None:
            return [(self.xs, self.ys)]
        ends = list(starts[1:]) + [len(self.xs)]
        return [(self.xs[a:b], self.ys[a:b]) for a, b in zip(starts, ends)]

    def svg(self, P):
        # (each outline its own path, painted in turn as matplotlib paints a collection's polygons: an overlap
        # painted twice, never cancelled by the other's winding)
        return "".join(self._svg_ring(P, xs, ys) for xs, ys in self.rings())

    def _svg_ring(self, P, xs, ys, o=None, close=True):
        if o is None:
            o = self.options
            if o.get("open") and to_color(o.get("edgecolor")):
                # (an open outline (matplotlib's Polygon(closed=False)): the face filled as closed, the edge stroked
                # without its closing segment)
                face = "" if not o.get("fill", True) else self._svg_ring(P, xs, ys, dict(o, edgecolor=None))
                return face + self._svg_ring(P, xs, ys, dict(o, fill=False), close=False)
        pts = [P.map(x, y, clip=o.get("log_clip", False)) for x, y in zip(xs, ys)]
        pts = [p for p in pts if p is not None]
        if len(pts) < 2:
            return ""
        cuts = o.get("subpaths") if len(pts) == len(xs) else None
        # (subpaths: several closed outlines in one path, a ring's two circles)
        d = "".join("M" + "L".join(_fmt(x) + " " + _fmt(y) for x, y in part) + ("Z" if close else "")
                    for part in ([pts[a:b] for a, b in zip(cuts, cuts[1:] + [len(pts)])] if cuts else [pts]))
        fill = to_color(o.get("color"), "#1f77b4") if o.get("fill", True) else "none"
        edge = to_color(o.get("edgecolor"))
        a = o.get("alpha")
        # (its outline's linestyle, as a line's: circle(..., linestyle='--')
        # was drawn solid, W11)
        dash = (o.get("dash") or DASHES.get(o.get("linestyle", "-"), None)) if edge else None
        # (a matplotlib patch's alpha on its edge too, replacing the edge color's own, as matplotlib draws it)
        ea = o.get("edge_alpha")
        if edge and ea is not None:
            edge = _without_alpha(edge)
        return '<path d="%s" fill="%s"%s%s%s%s/>' % (
            d, _esc(fill), ' fill-opacity="%s"' % _fmt_alpha(a) if a is not None else "",
            ' stroke="%s" stroke-width="%s"' % (_esc(edge), _fmt_width(o.get("thickness", 1))) if edge else "",
            ' stroke-opacity="%s"' % _fmt_alpha(ea) if edge and ea is not None else "",
            _dash_attrs(o, dash))

    def describe(self):
        return "filled region%s" % _label(self)


class Rects(Primitive):
    """Bars: (x, y, width, height) in data coordinates."""
    kind = "bars"

    def __init__(self, rects, **options):
        super().__init__(**options)
        self.rects = [tuple(float(v) for v in r) for r in rects]

    def _placed(self):
        # (the bars autoscaling counts: as they were drawn first (matplotlib's dataLim doesn't follow one moved or removed
        # since), and none of pyplot's with no width and no height, as matplotlib's _update_patch_limits)
        d = self.__dict__
        rects = d.get("_plotted_rects", self.rects)
        return [r for r in rects if r[2] or r[3]] if "_mpl_bars" in d else rects

    def bbox(self):
        # (a rectangle with a NaN or infinite corner adds nothing, as matplotlib's path of it)
        rects = [r for r in self._placed()
                 if all(math.isfinite(v) for v in (r[0], r[1], r[0] + r[2], r[1] + r[3]))]
        if not rects:
            return None
        xs = [r[0] for r in rects] + [r[0] + r[2] for r in rects]
        ys = [r[1] for r in rects] + [r[1] + r[3] for r in rects]
        return (min(xs), max(xs), min(ys), max(ys))

    def svg(self, P):
        o = self.options
        colors = o.get("colors")
        fill = to_color(o.get("color"), "#1f77b4")
        edge = to_color(o.get("edgecolor"))
        # (the edge's width, matplotlib's linewidth: none at 0)
        # (a width of 0 draws no edge; a negative one is drawn at its size, as matplotlib's renderer still draws it)
        lw = o.get("linewidth")
        lws = [abs(w) for w in o.get("linewidths") or []]
        if lw is not None and lw == 0:
            edge = None
        lw = 0.8 if lw is None else abs(lw)
        dashes = _dash_attrs(o, o.get("dash"))
        # (an edge color for each bar, matplotlib's edgecolor= as a list; one for all of them otherwise)
        edges = o.get("edgecolors")
        # (each bar's own style, once a bar has one its options above can't say: its Rectangle's setters, no fill)
        styles = o.get("bar_styles")
        out = []
        for i, (x, y, w, h) in enumerate(self.rects):
            # (a bar removed, or with a NaN: not drawn, as matplotlib's; an end at 0 or less on a log axis is far off the
            # picture, its edge too, as matplotlib's nonpositive='clip')
            if x != x or y != y or w != w or h != h:
                continue
            a, b = P.map(x, y, clip=True), P.map(x + w, y + h, clip=True)
            if a is None or b is None:
                continue
            if styles:
                s = styles[i]
                if s["hidden"] or o.get("bar_level", s["zorder"]) != s["zorder"]:
                    continue
                if s["turned"] is not None:
                    out.append(s["turned"].svg(P))
                    continue
                e, wd, al = s["edge"], abs(s["width"]), s["alpha"]
                stroke = e and e != "none" and wd != 0
                out.append('<rect x="%s" y="%s" width="%s" height="%s" fill="%s"%s%s%s/>' % (
                    _fmt(min(a[0], b[0])), _fmt(min(a[1], b[1])), _fmt(abs(b[0] - a[0])), _fmt(abs(b[1] - a[1])),
                    _esc(s["fill"]), _alpha_each(al),
                    ' stroke="%s" stroke-width="%s"' % (_esc(e), "%g" % wd) if stroke else "",
                    _dash_attrs(s, s["dash"]) if stroke else ""))
                continue
            c = colors[i % len(colors)] if colors else fill
            e = edges[i % len(edges)] if edges else edge
            wd = lws[i % len(lws)] if lws else lw
            out.append('<rect x="%s" y="%s" width="%s" height="%s" fill="%s"%s/>' % (
                _fmt(min(a[0], b[0])), _fmt(min(a[1], b[1])), _fmt(abs(b[0] - a[0])), _fmt(abs(b[1] - a[1])), _esc(c),
                ' stroke="%s" stroke-width="%s"%s' % (_esc(e), "%g" % wd, dashes) if e and e != "none" and wd != 0 else ""))
        return "<g%s>%s</g>" % ("" if styles else _alpha_each(o.get("alpha")), "".join(out))

    def describe(self):
        return "%d bars%s" % (len(self.rects), _label(self))


class Patches(Primitive):
    """Many filled polygons, each with its own color (contour and density
    plots).  Polygons of one color are drawn as one path."""
    kind = "patches"

    def __init__(self, polys, colors, **options):
        super().__init__(**options)
        self.polys = polys      # [[(x, y), ...], ...] in data coordinates
        self.colors = colors    # a CSS color per polygon

    def bbox(self):
        b = self.options.get("bbox")
        if b is not None:
            return b
        pts = [q for poly in self.polys for q in poly]
        if not pts:
            return None
        return (min(q[0] for q in pts), max(q[0] for q in pts), min(q[1] for q in pts), max(q[1] for q in pts))

    def svg(self, P):
        groups = {}
        for poly, c in zip(self.polys, self.colors):
            pts = [P.map(x, y) for x, y in poly]
            if any(p is None for p in pts) or len(pts) < 3:
                continue
            groups.setdefault(c, []).append("M" + "L".join(_fmt(x) + " " + _fmt(y) for x, y in pts) + "Z")
        a = self.options.get("alpha")
        out = []
        for c in sorted(groups):
            out.append('<path d="%s" fill="%s" stroke="%s" stroke-width="0.5" stroke-linejoin="round"/>' % (
                "".join(groups[c]), _esc(c), _esc(c)))
        return "<g%s>%s</g>" % (' opacity="%s"' % _fmt(a) if a is not None else "", "".join(out))

    def describe(self):
        return self.options.get("what") or "%d colored regions" % len(self.polys)


class Segments(Primitive):
    """Many short segments (slope fields), with arrowheads (vector fields)."""
    kind = "segments"

    def __init__(self, segs, **options):
        super().__init__(**options)
        self.segs = segs        # [((x0, y0), (x1, y1)), ...]

    def bbox(self):
        b = self.options.get("bbox")
        if b is not None:
            return b
        pts = [q for s in self.segs for q in s]
        if not pts:
            return None
        return (min(q[0] for q in pts), max(q[0] for q in pts), min(q[1] for q in pts), max(q[1] for q in pts))

    def svg(self, P):
        o = self.options
        color = to_color(o.get("color"), "#1f77b4")
        colors = o.get("colors")
        heads = o.get("heads", False)
        by = {}
        for i, (a, b) in enumerate(self.segs):
            pa, pb = P.map(*a), P.map(*b)
            if pa is None or pb is None:
                continue
            c = colors[i] if colors else color
            d = by.setdefault(c, [[], []])
            d[0].append("M%s %sL%s %s" % (_fmt(pa[0]), _fmt(pa[1]), _fmt(pb[0]), _fmt(pb[1])))
            if heads:
                dx, dy = pb[0] - pa[0], pb[1] - pa[1]
                L = math.hypot(dx, dy)
                if L > 0.5:
                    h = min(6.0, 0.4 * L)
                    ux, uy = dx / L, dy / L
                    bx, by_ = pb[0] - ux * h, pb[1] - uy * h
                    d[1].append("M%s %sL%s %sL%s %sZ" % (_fmt(pb[0]), _fmt(pb[1]), _fmt(bx - uy * h * 0.45), _fmt(by_ + ux * h * 0.45),
                                                       _fmt(bx + uy * h * 0.45), _fmt(by_ - ux * h * 0.45)))
        out = []
        for c in sorted(by):
            lines, hs = by[c]
            out.append('<path d="%s" stroke="%s" stroke-width="%s" stroke-linecap="round" fill="none"/>' % (
                "".join(lines), _esc(c), _fmt(o.get("thickness", 1.2))))
            if hs:
                out.append('<path d="%s" fill="%s"/>' % ("".join(hs), _esc(c)))
        return "<g>%s</g>" % "".join(out)

    def describe(self):
        return self.options.get("what") or "%d segments" % len(self.segs)


def _f32(v):
    """v rounded to float32 (back as a Python float)"""
    import struct
    try:
        return struct.unpack("f", struct.pack("f", v))[0]
    except OverflowError:
        return math.copysign(math.inf, v)


def _np_abs(x, y, single=False):
    """NumPy's absolute value of the complex x + yj, as NumPy 2.5.1 gives it (measured on x86-64, where it isn't
    math.hypot's correctly rounded value): the larger part times the square root of a fused 1 + r*r, r the smaller
    over the larger; each step float32 when single"""
    x, y = abs(x), abs(y)
    hi, lo = (x, y) if x >= y else (y, x)
    if hi == 0 or hi != hi or lo != lo or hi == math.inf:
        return math.hypot(x, y)
    if single:
        r = _f32(lo / hi)
        return _f32(hi * _f32(math.sqrt(_f32(1.0 + r * r))))
    r = lo / hi
    fma = getattr(math, "fma", None)
    if fma is None:
        from fractions import Fraction
        return hi * math.sqrt(float(Fraction(r) * Fraction(r) + 1))
    return hi * math.sqrt(fma(r, r, 1.0))


class Quiver(Primitive):
    """Arrows from points (x, y) along vectors (u, v), as matplotlib's quiver draws them: each a filled
    arrow whose shaft is `width` of the axes' width wide, headwidth 3, headlength 5 and headaxislength 4.5 shaft
    widths; an arrow shorter than its head (minshaft 1) shrinks whole, and one shorter than a shaft width (minlength
    1) is a dot. Lengths: |(u, v)| / scale axes widths (angles "uv", the default: the direction (u, v) on the
    screen), or with angles="xy" and scale_units="xy" from (x, y) to (x + u, y + v) in data, its length divided by
    scale. A length is capped at 2**16 shaft widths and a negative one is 0 (a dot), as matplotlib's; an arrow whose
    vector or color value is missing (u or v None) is not drawn. Options: fills, each arrow's (CSS color, opacity)
    in turn (or None: that arrow not drawn), cycling, none for no arrows, or a function giving them when drawn; thetas, each arrow's direction in
    radians (numeric angles=); pivot "tail", "middle" or "tip"."""
    kind = "quiver"

    def __init__(self, xs, ys, us, vs, scale, width, **options):
        super().__init__(**options)
        self.xs, self.ys = [_finite(v) for v in xs], [_finite(v) for v in ys]
        self.us, self.vs = [_finite(v) for v in us], [_finite(v) for v in vs]
        self.scale, self.width = scale, width

    def bbox(self):
        # (the arrows' tails only, as matplotlib's data limits, in xy units too: set the limits to show the tips)
        return _bbox(self.xs, self.ys)

    def _shape(self, n):
        """the arrow's outline in shaft widths, along +x from its tail at the origin (y down), n shaft widths long"""
        o = self.options
        hw, hl, ha = o.get("headwidth", 3.0), o.get("headlength", 5.0), o.get("headaxislength", 4.5)
        minlen = o.get("minlength", 1.0)
        # (single: n float32, as matplotlib's lengths from complex64 arrows, compared with float32 constants and
        # shrunk in float32, as NumPy's float32 with Python floats, those cast to float32 first)
        r32 = _f32 if o.get("single") else (lambda v: v)
        if n < r32(minlen):
            # (a dot, about the point whatever the pivot)
            r = minlen / 2
            return [(r * math.cos(k * math.pi / 3), r * math.sin(k * math.pi / 3)) for k in range(6)]
        minsh = o.get("minshaft", 1.0) * hl
        full = n if n >= r32(minsh) else minsh
        k = 1.0 if n >= r32(minsh) else (r32(n / r32(minsh)) if minsh else 0.0)
        pts = [(x * k, y * k) for x, y in
               [(0, -0.5), (full - ha, -0.5), (full - hl, -hw / 2), (full, 0), (full - hl, hw / 2), (full - ha, 0.5), (0, 0.5)]]
        pivot = o.get("pivot")
        tip = pts[3][0]
        if pivot in ("middle", "mid"):
            pts = [(a - tip / 2, b) for a, b in pts]
        elif pivot == "tip":
            pts = [(a - tip, b) for a, b in pts]
        return pts

    @staticmethod
    def _screen(P):
        """data -> pixels (x right, y up from the axes' corner), as matplotlib's transData: on a log axis a value
        not above 0 is 1000 decades below 1 (its nonpositive='clip')"""
        def t(v, log, lo, hi):
            if log:
                v = math.log10(v) if v > 0 else -1000.0
                lo, hi = math.log10(lo), math.log10(hi)
            return (v - lo) / (hi - lo)
        return lambda x, y: (t(x, P.xlog, P.xlo, P.xhi) * P.w, t(y, P.ylog, P.ylo, P.yhi) * P.h)

    def _eps(self, P):
        """matplotlib's eps for angles or scale units "xy" (not both): a thousandth of the largest magnitude of the
        axes' data limits"""
        boxes = [p.bbox() for p in getattr(P, "prims", None) or [self]]
        vals = [abs(v) for b in boxes if b is not None for v in b if v is not None]
        return max(vals) * 0.001 if vals else math.inf

    def svg(self, P):
        o = self.options
        fills = o.get("fills")
        if callable(fills):  # (mapped colors, at draw time)
            fills = fills()
        if fills is None:
            fills = [(to_color(o.get("color"), "#000000"), 1.0)]
        angles, su, thetas = o.get("angles", "uv"), o.get("scale_units"), o.get("thetas")
        sa = angles if isinstance(angles, str) else ""
        both = sa == "xy" and su == "xy"
        one = not both and (sa == "xy" or su == "xy")
        if one and (P.xlog or P.ylog):
            raise NotImplementedError("quiver with angles='xy' or scale_units='xy' (not both) on a log axis is not "
                                      "supported by Sagebrush's matplotlib")
        T = self._screen(P) if (both or one) else None
        eps = 1.0 if both else self._eps(P) if one else None
        # (the axes' width as matplotlib's bbox.width: negative in a box of negative width (negative spacing), so its
        # shaft widths run the other way, mirroring each arrow through its point, and an "xy" length is negative: a dot)
        sw = -P.w if getattr(P, "mirror", (False, False))[0] else P.w
        wpx = self.width * sw
        # (lengths in shaft widths: a / (scale * width) with a in axes widths, as numpy divides: by 0, inf or nan)
        den = self.scale * self.width
        out, run, run_fill = [], [], None
        for i, (x, y, u, v) in enumerate(zip(self.xs, self.ys, self.us, self.vs)):
            if None in (x, y, u, v) or not fills:
                continue
            fill = fills[i % len(fills)]
            if fill is None:
                continue
            p0 = P.map(x, y, clamp=False)
            if p0 is None:
                continue
            if T is not None:
                X0, Y0 = T(x, y)
                X1, Y1 = T(x + eps * u, y + eps * v)
                dx, dy = X1 - X0, Y1 - Y0
                ang_xy = math.atan2(dy, dx)
                len_xy = math.hypot(dx, dy) / eps if eps else math.nan
            # (a in axes widths: scale units "xy" measure pixels, as matplotlib's widthu_per_lenu)
            a = (len_xy if sa else _np_abs(u, v)) / sw if su == "xy" else _np_abs(u, v, o.get("single"))
            # (a scale of 0: numpy's a / ±0, an infinity signed by both a and the zero's sign, so a negative length (a
            # mirrored box's "xy" length) or a scale of -0.0 is -inf, a dot; 0 / 0 is NaN)
            inf0 = math.nan if a != a or a == 0 else math.copysign(math.inf, a * math.copysign(1.0, den))
            if o.get("single"):
                n = _f32(a * _f32(1.0 / den)) if den else inf0
            else:
                n = a / den if den else inf0
            if n != n:
                continue  # (a NaN length: matplotlib's NaN outline, nothing drawn)
            n = min(max(n, 0.0), 65536.0)
            if sa == "xy":
                th = ang_xy
            elif sa == "uv":
                th = math.atan2(v, u)
            elif su == "xy":
                # (numeric angles with scale units "xy": matplotlib's _make_verts replaces them with the "xy" angles
                # in radians before taking them as degrees)
                th = math.radians(ang_xy)
            else:
                th = thetas[i % len(thetas)] if thetas else 0.0
            ca, sn = math.cos(-th), math.sin(-th)
            d = "M" + "L".join("%s %s" % (_fmt(p0[0] + (a_ * ca - b * sn) * wpx), _fmt(p0[1] + (a_ * sn + b * ca) * wpx))
                               for a_, b in self._shape(n)) + "Z"
            # (each arrow over the ones before it, as matplotlib paints them: opaque arrows of one color in a row
            # one path, a translucent one a path of its own, so their opacities compound)
            if fill == run_fill and fill[1] >= 1:
                run.append(d)
                continue
            if run:
                out.append(self._path(run, run_fill))
            run, run_fill = [d], fill
        if run:
            out.append(self._path(run, run_fill))
        return "<g>%s</g>" % "".join(out)

    @staticmethod
    def _path(ds, fill):
        css, a = fill
        return '<path d="%s" fill="%s"%s/>' % ("".join(ds), _esc(css), ' fill-opacity="%s"' % _fmt_alpha(a) if a < 1 else "")

    def describe(self):
        return "%d arrows%s" % (len(self.xs), _label(self))


def _fmt_width(w):
    """A stroke width in the SVG: _fmt's, but a nonzero one too thin for two decimals keeps its digits (written
    '0' it was no edge at all; matplotlib draws it at its width)."""
    return "%.3g" % float(w) if 0 < abs(w) < 0.1 else _fmt(w)


def _fmt_alpha(a):
    return ("%.6f" % float(a)).rstrip("0").rstrip(".") or "0"


# (a line of text, in em: matplotlib 3.11's font's ascent and descent, and
# the line gap shared above and below each line when there are several)
_ASCENT, _DESCENT, _GAP = 0.76, 0.24, 0.2


def _anchor(P, x, y, o):
    """A text's anchor in pixels: (x, y) in data coordinates, or in the
    axes' or the figure's fractions or pixels (o["coords"]), moved by
    o["offset"] pixels (y up), as matplotlib's annotate places them."""
    c = o.get("coords")
    if c is None:
        p = P.map(x, y, clamp=False)
    elif x is None or y is None:
        return None
    elif c == "axes fraction":
        p = P.frac(x, y)
    elif c == "axes pixels":
        # (from the box's own lower left corner, which a negative box has on its right or top)
        ox, oy = P.frac(0, 0)
        p = (ox + x, oy - y)
    else:
        W, H = P.fig
        p = (x * W, H - y * H) if c == "figure fraction" else (x, H - y)  # (y up, then flipped, as matplotlib's)
    off = o.get("offset")
    return (p[0] + off[0], p[1] - off[1]) if p and off else p


def _inside(P, p):
    return p is not None and P.left - 1e-9 <= p[0] <= P.left + P.w + 1e-9 and P.top - 1e-9 <= p[1] <= P.top + P.h + 1e-9


class Text(Primitive):
    kind = "text"
    # pixels per unit of its fontsize when drawn: 1 for a size given in
    # pixels (matplotlib's Text, converted when it is made), 100/72 for
    # Sage's text(), whose fontsize stays in points in its options
    _px_per_size = 1

    def __init__(self, string, x, y, **options):
        super().__init__(**options)
        self.string, self.x, self.y = str(string), _finite(x), _finite(y)

    def _px(self):
        return float(self.options.get("fontsize", 11)) * self._px_per_size

    def bbox(self):
        if self.x is None or self.y is None or self.options.get("no_bbox"):
            return None
        return (self.x, self.x, self.y, self.y)

    def legend(self):
        # (an arrow drawn for a labelled FancyArrowPatch: its legend entry, a patch's swatch; option patch_label)
        return self.options.get("patch_label")

    def svg(self, P):
        o = self.options
        # (what matplotlib refuses when it draws the annotation: kept as a
        # class and its arguments, a fresh exception each draw; "error"
        # before annotation_clip's check, "later" after it)
        if "_xy" in o:  # (an annotation: its point read now, as matplotlib's; one not finite draws nothing)
            from matplotlib._annotations import refresh_xy
            refresh_xy(self)
            if o.get("_xy_bad") and "offset" in o:  # (its text placed from that point: nothing drawn)
                return ""
        if o.get("error") is not None:
            raise o["error"][0](*o["error"][1:])
        if o.get("hidden"):
            return ""  # (an artist set not visible: nothing drawn, as matplotlib's)
        if o.get("only_inside") is not None and not _inside(P, _anchor(P, *o["only_inside"])):
            return ""  # (an annotation of a point outside the axes, as matplotlib's annotation_clip)
        if o.get("later") is not None:
            raise o["later"][0](*o["later"][1:])
        if o.get("raster_error") is not None:
            # (pyplot's: what matplotlib's Agg raises drawing this text, a PNG only; an SVG draws it)
            from matplotlib.pyplot import _raster
            if _raster[0]:
                raise o["raster_error"][0](*o["raster_error"][1:])
        p = _anchor(P, self.x, self.y, o)
        if p is None:
            return ""
        # (pyplot's text turned in its default rotation_mode: turned, then the turned box aligned by ha and va, as
        # matplotlib's; drawn as its annotations are)
        turned = o.get("rotation_mode") == "default" and float(o.get("rotation", 0) or 0) % 360
        if o.get("box") or o.get("arrow") or o.get("clip_axes") or turned:
            from matplotlib._annotations import annotation_svg  # (pyplot's bbox= and arrowprops=, loaded when used)
            return annotation_svg(self, P, p)
        return self._svg_at(P, p)

    def _box(self, p):
        """(baselines, top, bottom): the text's lines at the anchor p, in
        pixels, as matplotlib lays them out: each line its font's ascent and
        descent high (and the line gap, for several), the block aligned as a
        whole, by its last line's baseline for "baseline"."""
        o = self.options
        n = self.string.count("\n") + 1
        fs = self._px()
        gap = _GAP if n > 1 else 0
        a, d = (_ASCENT + gap / 2) * fs, (_DESCENT + gap / 2) * fs
        more = [0] * n  # what the marks over a line's letters (two bars) need above its ascent and the gap
        if n > 1 and "\\" in self.string:
            for i, line in enumerate(map(_rich, self.string.split("\n"))):
                if ' data-over="' in line:
                    from _pdf import label_top
                    more[i] = max(0, label_top(line, fs) + (0.06 - _ASCENT - _GAP) * fs)
        h = n * (a + d) + sum(more)
        top = {"top": p[1], "bottom": p[1] - h, "baseline": p[1] + d - h}.get(o.get("vertical_alignment", "center"), p[1] - h / 2)
        return [top + a + i * (a + d) + sum(more[:i + 1]) for i in range(n)], top, top + h

    def _extent(self, p):
        """(x0, y0, x1, y1): the box the text takes at the anchor p, in
        pixels, its width estimated at 0.6 em a character (no text: the
        anchor, as matplotlib's)."""
        if not self.string:
            return p[0], p[1], p[0], p[1]
        o = self.options
        fs = self._px()
        _, top, bottom = self._box(p)
        w = 0.6 * fs * max(len(_strip_tags(_rich(s))) for s in self.string.split("\n"))
        x0 = {"left": p[0], "right": p[0] - w}.get(o.get("horizontal_alignment", "center"), p[0] - w / 2)
        return x0, top, x0 + w, bottom

    def _svg_at(self, P, p):
        o = self.options
        anchor = {"left": "start", "right": "end", "center": "middle"}.get(o.get("horizontal_alignment", "center"), "middle")
        base = {"top": "hanging", "bottom": "auto", "center": "middle", "baseline": "auto"}.get(o.get("vertical_alignment", "center"), "middle")
        color = to_color(o.get("color"))
        rot = o.get("rotation", 0)
        fs = self._px()
        bold = o.get("weight") == "bold"
        rich = (lambda s: P.markup.svg(s, fs)) if getattr(P, "markup", None) else (lambda s: _rich(s, bold))
        if o.get("parse_math") is False:  # (matplotlib's: a $ is a dollar sign)
            rich = lambda s: _kept(_esc(s))
        if "\n" in self.string:
            # (several lines: each its own text, at its baseline)
            lines = self.string.split("\n")
            texts = [(p[0], y, rich(s), "auto", anchor) for s, y in zip(lines, self._box(p)[0])]
            ha, ma = o.get("horizontal_alignment", "center"), o.get("multialignment")
            if ma in ("left", "center", "right") and ma != ha:
                # (multialignment: each line placed by it within the block, which ha places by its widest line, as
                # matplotlib's)
                # (each line drawn from its own left, its spaces kept (as no-break spaces, outside mathtext): an SVG
                # text drops spaces at its ends and runs of them, which matplotlib's layout counts)
                from matplotlib._annotations import line_widths
                ws = line_widths(self)
                W = max(ws)
                left = {"left": p[0], "right": p[0] - W}.get(ha, p[0] - W / 2)
                share = {"left": 0.0, "right": 1.0}.get(ma, 0.5)

                def kept(s):
                    import re
                    parts = re.split(r"(?<!\\)(\$)", s)
                    inside, out = False, []
                    for part in parts:
                        if part == "$":
                            inside = not inside
                            out.append(part)
                        else:
                            out.append(part if inside else part.replace(" ", "\u00a0"))
                    return "".join(out) if not inside else s
                texts = [(left + share * (W - w), y, rich(kept(s)), b, "start")
                         for s, w, (_, y, _, b, _) in zip(lines, ws, texts)]
        else:
            texts = [(p[0], p[1], rich(self.string), base, anchor)]
        # (background_color: a box behind the text, as wide as its
        # characters at about 0.6 em each, placed by the same alignment and
        # turned by the same rotation, CORR-896-6)
        box = ""
        bg = to_color(o.get("background_color"))
        if bg:
            w, hh = 0.6 * fs * len(self.string) + 4, fs + 2
            x0 = {"start": p[0] - 2, "end": p[0] - w + 2}.get(anchor, p[0] - w / 2)
            y0 = {"hanging": p[1] - 1, "auto": p[1] - fs * 0.8 - 1}.get(base, p[1] - hh / 2)
            box = '<rect x="%s" y="%s" width="%s" height="%s" fill="%s"%s/>' % (
                _fmt(x0), _fmt(y0), _fmt(w), _fmt(hh), _esc(bg),
                ' transform="rotate(%s %s %s)"' % (_fmt(-float(rot)), _fmt(p[0]), _fmt(p[1])) if rot else "")
        return box + "".join('<text x="%s" y="%s" font-size="%s" text-anchor="%s" dominant-baseline="%s"%s%s>%s</text>' % (
            _fmt(x), _fmt(y), _fmt(fs), a, base,
            (_BOLD if bold else "") + (' font-style="italic"' if o.get("slant", "normal") != "normal" else "") + (
                ' fill="%s"' % _esc(color) if color else "") + (
                ' opacity="%s"' % _fmt_alpha(o["alpha"]) if o.get("alpha") is not None else "") + (
                ' font-family="%s"' % _esc(o["family"]) if o.get("family") else ""),
            ' transform="rotate(%s %s %s)"' % (_fmt(-float(rot)), _fmt(p[0]), _fmt(p[1])) if rot else "", body)
            for x, y, body, base, a in texts)

    def describe(self):
        return 'text "%s"' % self.string


class Arrow(Primitive):
    kind = "arrow"

    def __init__(self, tail, head, **options):
        super().__init__(**options)
        self.tail = (_finite(tail[0]), _finite(tail[1]))
        self.head = (_finite(head[0]), _finite(head[1]))

    def bbox(self):
        return _bbox([self.tail[0], self.head[0]], [self.tail[1], self.head[1]])

    def svg(self, P):
        a, b = P.map(*self.tail, clamp=False), P.map(*self.head, clamp=False)
        if a is None or b is None:
            return ""
        o = self.options
        c = _esc(to_color(o.get("color"), "currentColor"))
        w = float(o.get("thickness", 1.5))
        dx, dy = b[0] - a[0], b[1] - a[1]
        L = math.hypot(dx, dy) or 1.0
        ux, uy = dx / L, dy / L
        # (shorten: pixels taken off, half at each end, Sage's arrowshorten;
        # head_shorten: the head stops that many more short, at the edge of
        # a graph's vertex marker)
        half = min(float(o.get("shorten", 0)) / 2, L / 2)
        if half:
            a = (a[0] + ux * half, a[1] + uy * half)
            b = (b[0] - ux * half, b[1] - uy * half)
        cut = min(float(o.get("head_shorten", 0)), max(L - 2 * half, 0))
        if cut:
            b = (b[0] - ux * cut, b[1] - uy * cut)
        hl, hw = 4 + 3 * w, 2 + 1.6 * w
        bx, by = b[0] - ux * hl, b[1] - uy * hl
        head = "M%s %sL%s %sL%s %sZ" % (_fmt(b[0]), _fmt(b[1]), _fmt(bx - uy * hw), _fmt(by + ux * hw), _fmt(bx + uy * hw), _fmt(by - ux * hw))
        dash = DASHES.get(o.get("linestyle", "-"), None)
        return '<path d="M%s %sL%s %s" stroke="%s" stroke-width="%s"%s/><path d="%s" fill="%s"/>' % (
            _fmt(a[0]), _fmt(a[1]), _fmt(bx), _fmt(by), c, _fmt_width(w),
            ' stroke-dasharray="%s"' % dash if dash else "", head, c)

    def describe(self):
        return "arrow from (%s, %s) to (%s, %s)" % (_num(self.tail[0]), _num(self.tail[1]), _num(self.head[0]), _num(self.head[1]))


class Image(Primitive):
    """A raster picture (a data: URL) over the data box [x0, x1] x [y0, y1]:
    contourf's and imshow's large grids, one <image> rather than a rectangle
    per cell."""
    kind = "image"
    # (a callable run before the image is drawn, or None: matplotlib's image, to make its pixels again after a change)
    _refresh = None

    def __init__(self, href, x0, x1, y0, y1, **options):
        super().__init__(**options)
        self.href, self.x0, self.x1, self.y0, self.y1 = href, float(x0), float(x1), float(y0), float(y1)

    def bbox(self):
        return (min(self.x0, self.x1), max(self.x0, self.x1), min(self.y0, self.y1), max(self.y0, self.y1))

    def legend(self):
        return None

    def svg(self, P):
        if self._refresh is not None:
            self._refresh()
        o = self.options
        # (axes_frac: the extent in the Axes' fractions (transform=ax.transAxes), not data)
        pm = (lambda x, y, clamp=False: P.frac(x, y)) if o.get("axes_frac") else P.map
        crosses = (P.xlog and min(self.x0, self.x1) <= 0) or (P.ylog and min(self.y0, self.y1) <= 0)
        if ((P.xlog or P.ylog) and not o.get("axes_frac") and (o.get("pixelated") or crosses)
                and getattr(self, "_px", None) is not None):
            # (a smooth one whose extent reaches 0 or below on a log axis too: its positive part, nearest cells, not
            # nothing)
            # (a sharp picture on a log axis: resampled over the part of it in view, each drawn pixel the cell its data
            # coordinate falls in, as matplotlib resamples through a nonlinear transform; a smooth one stretched)
            return self._log_svg(P)
        a, b = pm(self.x0, self.y1, clamp=False), pm(self.x1, self.y0, clamp=False)
        # (an image of no pixels (no rows or no columns) draws nothing, made visible or not, as matplotlib's)
        if a is None or b is None or self.href is None:
            return ""
        x, y = min(a[0], b[0]), min(a[1], b[1])
        w, h = abs(b[0] - a[0]), abs(b[1] - a[1])
        # (options first_row_y and first_col_x: the data coordinates of the
        # picture's first row and column; otherwise its top row is at the top)
        sx = sy = 1
        o = self.options
        if o.get("first_row_y") is not None:
            other = self.y0 if float(o["first_row_y"]) == self.y1 else self.y1
            p, q = pm(self.x0, float(o["first_row_y"]), clamp=False), pm(self.x0, other, clamp=False)
            if p is not None and q is not None and p[1] > q[1]:
                sy = -1
        if o.get("first_col_x") is not None:
            other = self.x1 if float(o["first_col_x"]) == self.x0 else self.x0
            p, q = pm(float(o["first_col_x"]), self.y0, clamp=False), pm(other, self.y0, clamp=False)
            if p is not None and q is not None and p[0] > q[0]:
                sx = -1
        flip = ""
        if sx != 1 or sy != 1:
            flip = ' transform="matrix(%d 0 0 %d %s %s)"' % (sx, sy, _fmt(2 * x + w if sx < 0 else 0), _fmt(2 * y + h if sy < 0 else 0))
        href = self.href
        return '<image href="%s" x="%s" y="%s" width="%s" height="%s" preserveAspectRatio="none"%s%s/>' % (
            _esc(href), _fmt(x), _fmt(y), _fmt(w), _fmt(h),
            ' style="image-rendering:pixelated"' if o.get("pixelated") else "", flip)

    def _log_svg(self, P):
        """the picture on a panel with a log axis: the part of its extent in view (a log axis's nonpositive part
        left out), each drawn pixel the source cell its data coordinate falls in (the picture's first row and column
        where its options say), a PNG drawn unflipped; nothing when no part is in view"""
        import numpy as np
        px = self._px
        nr, nc = px.shape[0], px.shape[1]
        o = self.options

        def visible(lo, hi, vlo, vhi, log):
            a, b = min(lo, hi), max(lo, hi)
            a, b = max(a, min(vlo, vhi)), min(b, max(vlo, vhi))
            if log and a <= 0:
                return None
            return (a, b) if a < b else None
        xs = visible(self.x0, self.x1, P.xlo, P.xhi, P.xlog)
        ys = visible(self.y0, self.y1, P.ylo, P.yhi, P.ylog)
        if xs is None or ys is None:
            return ""
        p0, p1 = P.map(xs[0], ys[1], clamp=False), P.map(xs[1], ys[0], clamp=False)
        if p0 is None or p1 is None:
            return ""
        x, y = min(p0[0], p1[0]), min(p0[1], p1[1])
        w, h = abs(p1[0] - p0[0]), abs(p1[1] - p0[1])
        W, H = max(1, min(2048, int(round(w)))), max(1, min(2048, int(round(h))))

        def data_at(log, frac, lo, hi):
            # (a fraction across the drawn box back to data, on the axis's scale)
            if log:
                return 10 ** (math.log10(lo) + frac * (math.log10(hi) - math.log10(lo)))
            return lo + frac * (hi - lo)
        # (the drawn box's left and right in data, its top and bottom, as the panel's directions put them)
        xl, xr = (xs[0], xs[1]) if P.map(xs[0], ys[0], clamp=False)[0] <= P.map(xs[1], ys[0], clamp=False)[0] else (xs[1], xs[0])
        yt, yb = (ys[1], ys[0]) if P.map(xs[0], ys[1], clamp=False)[1] <= P.map(xs[0], ys[0], clamp=False)[1] else (ys[0], ys[1])
        fc = float(o.get("first_col_x", self.x0))
        lc = self.x1 if fc == self.x0 else self.x0
        fr = float(o.get("first_row_y", self.y1))
        lr = self.y0 if fr == self.y1 else self.y1
        cols = [min(nc - 1, max(0, int(math.floor((data_at(P.xlog, (i + 0.5) / W, xl, xr) - fc) / (lc - fc) * nc))))
                for i in range(W)] if lc != fc else [0] * W
        rows = [min(nr - 1, max(0, int(math.floor((data_at(P.ylog, (j + 0.5) / H, yt, yb) - fr) / (lr - fr) * nr))))
                for j in range(H)] if lr != fr else [0] * H
        out = np.ascontiguousarray(px[np.array(rows)][:, np.array(cols)]).astype(np.uint8)
        return '<image href="%s" x="%s" y="%s" width="%s" height="%s" preserveAspectRatio="none" style="image-rendering:pixelated"/>' % (
            _esc(png_url(out)), _fmt(x), _fmt(y), _fmt(w), _fmt(h))

    def describe(self):
        return self.options.get("what") or "image"


class AxLine(Primitive):
    """A horizontal or vertical line across the panel (axhline, axvline), or
    across the part `span` of it (fractions of the panel's width or height,
    from its left or bottom: matplotlib's xmin and xmax, or ymin and ymax)."""
    kind = "axline"

    def __init__(self, value, vertical, span=(0.0, 1.0), **options):
        super().__init__(**options)
        self.value, self.vertical = float(value), vertical
        self.span = (float(span[0]), float(span[1]))

    def bbox(self):
        # (its value is in the data limits along its own axis only, as
        # matplotlib's: the other axis is the panel's)
        v = self.value
        # (a value not finite, or a span with neither end finite: no data, as matplotlib's path of NaN or infinite
        # points; one finite end keeps its point)
        if not (math.isfinite(v) and any(math.isfinite(f) for f in self.span)):
            return None
        return (v, v, None, None) if self.vertical else (None, None, v, v)

    def svg(self, P):
        o = self.options
        a, b = self.span
        if self.vertical:
            p = P.map(self.value, P.ylo, clamp=False)
            if p is None:
                return ""
            d = "M%s %sV%s" % (_fmt(p[0]), _fmt(P.frac(0, a)[1]), _fmt(P.frac(0, b)[1]))
        else:
            p = P.map(P.xlo, self.value, clamp=False)
            if p is None:
                return ""
            d = "M%s %sH%s" % (_fmt(P.frac(a, 0)[0]), _fmt(p[1]), _fmt(P.frac(b, 0)[0]))
        dash = DASHES.get(o.get("linestyle", "-"))
        # (ends, of a line over a part of the panel: matplotlib's solid lines end half their width past their ends)
        return '<path d="%s" stroke="%s" stroke-width="%s"%s%s/>' % (
            d, _esc(to_color(o.get("color"), "currentColor")), _fmt_width(o.get("thickness", 1)),
            ' stroke-dasharray="%s"' % dash if dash else
            ' stroke-linecap="%s"' % o["ends"] if o.get("ends") and (self.span != (0.0, 1.0) or o.get("free")) else "",
            ' stroke-opacity="%s"' % _fmt_alpha(o["alpha"]) if o.get("alpha") is not None else "")

    def describe(self):
        return "%s line at %s = %s" % ("vertical" if self.vertical else "horizontal", "x" if self.vertical else "y", _num(self.value))


def _label(p):
    s = p.legend()
    return ' "%s"' % s if s else ""


# ------------------------------------------------------------------ a panel

def _even_steps(vals, v):
    """v's place among the increasing values vals: i at the i-th (the last of equal ones), linear between them; as far
    again as they all are below the first and beyond the last.  Ported from Matplotlib 3.11.1's
    Colorbar._forward_boundaries (matplotlib License; NOTICE.md)"""
    n = len(vals) - 1
    eps = (vals[-1] - vals[0]) * 1e-6
    if v < vals[0] - eps:
        return -n
    if v >= vals[-1]:
        return n if v <= vals[-1] + eps else 2 * n
    i = 0
    while v >= vals[i + 1]:
        i += 1
    return i + max(0.0, (v - vals[i]) / (vals[i + 1] - vals[i]))


class _Placed:
    """Data -> pixel mapping of a laid-out panel."""

    def __init__(self, left, top, w, h, xlo, xhi, ylo, yhi, xlog, ylog):
        self.left, self.top, self.w, self.h = left, top, w, h
        self.xlo, self.xhi, self.ylo, self.yhi = xlo, xhi, ylo, yhi
        self.xlog, self.ylog = xlog, ylog
        self._x0, self._x1 = self._t(xlo, xlog), self._t(xhi, xlog)
        self._y0, self._y1 = self._t(ylo, ylog), self._t(yhi, ylog)
        # (a box of negative width or height, as negative spacing gives: its axes fractions run the other way too)
        self.mirror = (False, False)

    # (the axis with a scale of equal steps between given values, and those values: a boundary colorbar's)
    _warp = None

    def warp(self, a, vals):
        self._warp = (a, vals)
        if a == "x":
            self._x0, self._x1 = _even_steps(vals, self.xlo), _even_steps(vals, self.xhi)
        else:
            self._y0, self._y1 = _even_steps(vals, self.ylo), _even_steps(vals, self.yhi)

    def frac(self, fx, fy):
        """Axes fractions (from the left and the bottom) in pixels."""
        mx, my = self.mirror
        # (y up, then flipped, as matplotlib's transAxes and its SVG: a fraction lands exactly where data there does)
        return (self.left + (1 - fx if mx else fx) * self.w, self.top + fy * self.h if my else self.top + self.h - fy * self.h)

    def of(self, p):
        """The placing the primitive p is drawn with: this one, or, with its option place (what its x and its y are:
        "data", "axes" (fractions of the box), "figure" (fractions of the figure, y up) or a number, the pixels one of
        its units is, from the figure's lower left corner), and None or, called with this placing, that of the other
        Axes whose data and fractions they are), one whose axes read those (matplotlib's transform=)."""
        place = p.options.get("place")
        if place is None:
            return self
        import copy
        q = copy.copy(self)
        by = place[2](self) if place[2] is not None else None
        for i, c in enumerate(place[:2]):
            if c == "data" and by is None:
                continue
            # (the value at the box's left (its bottom), and at its right (its top), as frac and _anchor place them)
            size = self.fig[i]
            near, wide = (self.left, self.w) if i == 0 else (size - self.top - self.h, self.h)
            if by is not None and c in ("data", "axes"):
                # (the other box, and what is at its ends, found at this one's)
                start, long = (by.left, by.w) if i == 0 else (size - by.top - by.h, by.h)
                a, b = (0.0, 1.0) if c == "axes" else (by._x0, by._x1) if i == 0 else (by._y0, by._y1)
                lo, hi = (a + (v - start) / long * (b - a) for v in (near, near + wide))
                if c == "data":
                    log = by.xlog if i == 0 else by.ylog
                    # (the ends themselves within a float's range, for what asks where the box ends)
                    ends = [10.0 ** max(-300.0, min(300.0, v)) for v in (lo, hi)] if log else (lo, hi)
                    if i == 0:
                        (q.xlo, q.xhi), q._x0, q._x1, q.xlog = ends, lo, hi, log
                    else:
                        (q.ylo, q.yhi), q._y0, q._y1, q.ylog = ends, lo, hi, log
                    if by._warp is not None and by._warp[0] == "xy"[i]:
                        q._warp = by._warp
                    elif q._warp is not None and q._warp[0] == "xy"[i]:
                        q._warp = None
                    continue
            elif c == "axes":
                lo, hi = (1.0, 0.0) if self.mirror[i] else (0.0, 1.0)
            else:
                unit = float(size) if c == "figure" else c
                lo, hi = near / unit, (near + wide) / unit
            if i == 0:
                q.xlo = q._x0 = lo
                q.xhi = q._x1 = hi
                q.xlog = False
            else:
                q.ylo = q._y0 = lo
                q.yhi = q._y1 = hi
                q.ylog = False
            if q._warp is not None and q._warp[0] == "xy"[i]:
                q._warp = None
        return q

    @staticmethod
    def _t(v, log):
        if not log:
            return v
        return math.log10(v) if v is not None and v > 0 else None

    def map(self, x, y, clamp=True, clip=False):
        if x is None or y is None:
            return None
        # (clip: 0 or less on a log axis is far below its low end, as matplotlib's nonpositive='clip')
        tx = -1000.0 if clip and self.xlog and x <= 0 else self._t(x, self.xlog)
        ty = -1000.0 if clip and self.ylog and y <= 0 else self._t(y, self.ylog)
        if tx is None or ty is None:
            return None
        if self._warp is not None:
            if self._warp[0] == "x":
                tx = _even_steps(self._warp[1], x)
            else:
                ty = _even_steps(self._warp[1], y)
        px = self.left + (tx - self._x0) / (self._x1 - self._x0) * self.w
        py = self.top + self.h - (ty - self._y0) / (self._y1 - self._y0) * self.h
        if clamp:  # keep huge values (tan near a pole) from overflowing the SVG
            px = max(-1e5, min(1e5, px))
            py = max(-1e5, min(1e5, py))
        return px, py

    def map_all(self, xs, ys):
        """map(x, y) of each point, clamped, in one loop (the same numbers:
        a plot of many points spends its time here)."""
        if self.xlog or self.ylog or self._warp is not None:
            return [self.map(x, y) for x, y in zip(xs, ys)]
        left, w, x0, dx = self.left, self.w, self._x0, self._x1 - self._x0
        bottom, h, y0, dy = self.top + self.h, self.h, self._y0, self._y1 - self._y0
        out = []
        for x, y in zip(xs, ys):
            if x is None or y is None:
                out.append(None)
                continue
            px = left + (x - x0) / dx * w
            py = bottom - (y - y0) / dy * h
            out.append((-1e5 if px < -1e5 else 1e5 if px > 1e5 else px, -1e5 if py < -1e5 else 1e5 if py > 1e5 else py))
        return out


# (_fmt_int's text of each hundredth m, after its integer part)
_HUNDREDTHS = ["" if m == 0 else ".0" + str(m) if m < 10 else "." + str(m // 10) if m % 10 == 0 else "." + str(m)
               for m in range(100)]


def _floats_or_none(vals):
    """whether vals is a list of floats and Nones, no NaN among them: (True, whether a None is), or (False, False)"""
    if type(vals) is not list:
        return False, False
    none = False
    for v in vals:
        if type(v) is not float:
            if v is not None:
                return False, False
            none = True
        elif v != v:
            return False, False
    return True, none


_NP_POINTS = 512  # (below this many points the loop is as fast as numpy's round trip)


def _mapped_text_np(xs, ys, left, w, x0, dx, bottom, h, y0, dy):
    """_mapped_text by numpy, the same float operations in the same order on each point, or None where that isn't
    certain: data other than floats and Nones, a NaN, a placement not all floats, a zero span (map_all raises)"""
    okx, nx = _floats_or_none(xs)
    oky, ny = _floats_or_none(ys) if okx else (False, False)
    # (a None in the data: the loop's, which leaves it out at no cost)
    if not oky or nx or ny or len(xs) != len(ys) or dx == 0 or dy == 0 or any(type(v) is not float for v in (left, w, x0, dx, bottom, h, y0, dy)):
        return None
    import numpy as np
    nan = math.nan
    # (fromiter: float() of each, a float itself)
    X = np.fromiter([nan if v is None else v for v in xs] if nx else xs, float, len(xs))
    Y = np.fromiter([nan if v is None else v for v in ys] if ny else ys, float, len(ys))
    # (a None, now a NaN: the point left out, as map_all's)
    gone = np.isnan(X) | np.isnan(Y) if nx or ny else None
    out = []
    # (no warning or error where the plain arithmetic gives an infinity or a NaN quietly: those are printf's below)
    with np.errstate(all="ignore"):
        cols = []
        for v in (left + (X - x0) / dx * w, bottom - (Y - y0) / dy * h):
            if np.any(v < -1e5) or np.any(v > 1e5):
                v = np.where(v < -1e5, -1e5, np.where(v > 1e5, 1e5, v))
            n = v * 100.0
            f = np.floor(n)
            d = n - f
            e = d - 0.5
            # (_fmt_int's own text: within a hair of half a hundredth, or a NaN (an infinite span, or a None), printf's;
            # clamped, no other value is too large for it)
            bad = ((e > -1e-6) & (e < 1e-6)) | np.isnan(n)
            r = f + (d > 0.5)
            if np.any(bad):
                r = np.where(bad, 0.0, r)
                odd = np.nonzero(bad & ~gone if gone is not None else bad)[0].tolist()
            else:
                odd = ()
            cols.append((v, odd, r.astype(np.int64).tolist()))
    for v, odd, r in cols:
        hund = _HUNDREDTHS
        t = ["-" + str(-k // 100) + hund[-k % 100] if k < 0 else str(k // 100) + hund[k % 100] for k in r]
        for i in odd:
            t[i] = _fmt_printf(float(v[i]))
        if gone is not None:
            for i in np.nonzero(gone)[0].tolist():
                t[i] = None
        out.append(t)
    return out[0], out[1]


def _mapped_text(P, xs, ys):
    """(sx, sy): _fmt of each point's map_all coordinates, None for a point left out, in one loop without the pairs
    or the calls (the same text: a plot of many points spends its time here); (None, None) where it doesn't apply
    (a log axis, another placement, CPython's printf)"""
    if type(P) is not _Placed or P.xlog or P.ylog or _fmt is not _fmt_int:
        return None, None
    left, w, x0, dx = P.left, P.w, P._x0, P._x1 - P._x0
    bottom, h, y0, dy = P.top + P.h, P.h, P._y0, P._y1 - P._y0
    if type(xs) is list and len(xs) >= _NP_POINTS and "numpy" in sys.modules:
        # (many points, numpy already loaded (never imported for this alone): numpy's, where it is certainly the same)
        r = _mapped_text_np(xs, ys, left, w, x0, dx, bottom, h, y0, dy)
        if r is not None:
            return r
    hund, floor, printf = _HUNDREDTHS, math.floor, _fmt_printf
    out_x, out_y = [], []
    for x, y in zip(xs, ys):
        if x is None or y is None:
            out_x.append(None)
            out_y.append(None)
            continue
        # (map_all's arithmetic and clamp, then _fmt_int's, for x and for y)
        px = left + (x - x0) / dx * w
        py = bottom - (y - y0) / dy * h
        px = -1e5 if px < -1e5 else 1e5 if px > 1e5 else px
        py = -1e5 if py < -1e5 else 1e5 if py > 1e5 else py
        n = px * 100.0
        if not -1e15 < n < 1e15:
            s = printf(px)
        else:
            f = floor(n)
            d = n - f
            if -1e-6 < d - 0.5 < 1e-6:
                s = printf(px)
            else:
                r = f + 1 if d > 0.5 else f
                s = "-" + str(-r // 100) + hund[-r % 100] if r < 0 else str(r // 100) + hund[r % 100]
        out_x.append(s)
        n = py * 100.0
        if not -1e15 < n < 1e15:
            s = printf(py)
        else:
            f = floor(n)
            d = n - f
            if -1e-6 < d - 0.5 < 1e-6:
                s = printf(py)
            else:
                r = f + 1 if d > 0.5 else f
                s = "-" + str(-r // 100) + hund[-r % 100] if r < 0 else str(r // 100) + hund[r % 100]
        out_y.append(s)
    return out_x, out_y


def _without_alpha(c):
    """a CSS color without its alpha: '#rrggbbaa' and '#rgba' as '#rrggbb' and '#rgb', 'rgba(r, g, b, a)' as
    '#rrggbb'; another as it is"""
    if not c or not isinstance(c, str):
        return c
    if c.startswith("#") and len(c) in (5, 9):
        return c[:len(c) - (1 if len(c) == 5 else 2)]
    if c.startswith("rgba(") and c.endswith(")"):
        try:
            r, g, b = (int(round(float(v))) for v in c[5:-1].split(",")[:3])
        except ValueError:
            return c
        return "#%02x%02x%02x" % (r, g, b)
    return c


def _range(lo, hi, log):
    """the axis's range: a degenerate one widened (hi < lo stays: an inverted axis, as matplotlib's)"""
    if lo is None:
        return (1.0, 10.0) if log else (-1.0, 1.0)
    if hi == lo or (not log and abs(hi - lo) < 1e-12 * max(1.0, abs(lo))):
        d = abs(lo) * 0.1 if lo else 1.0
        return (lo / 2, lo * 2) if log and lo > 0 else (lo - d, hi + d)
    return lo, hi


def _mpl_decade_less(x):
    # (matplotlib.ticker._decade_less, base 10, for x > 0: the decade below x, strictly)
    less = 10.0 ** math.floor(math.log(x) / math.log(10.0))
    return less / 10.0 if less == x else less


def _mpl_decade_greater(x, warn=None):
    # (matplotlib.ticker._decade_greater, base 10, for x > 0: the decade above x, strictly; past the doubles inf, with
    # numpy's overflow warning, given by warn (once per autoscaling) if given)
    try:
        greater = 10.0 ** math.ceil(math.log(x) / math.log(10.0))
    except OverflowError:
        if warn is not None:
            warn()
        else:
            import warnings
            warnings.warn("overflow encountered in scalar power", RuntimeWarning, stacklevel=4)
        return math.inf
    return greater * 10.0 if greater == x else greater


def _mpl_decade_le(v):
    """matplotlib's _decade_less_equal, base 10, for v > 0: 10 ** floor(ln v / ln 10), as computed there (1000 gives
    100: ln 1000 / ln 10 is just under 3); below the doubles 0.0"""
    return 10.0 ** math.floor(math.log(v) / math.log(10.0))


def _mpl_decade_ge(v):
    """matplotlib's _decade_greater_equal, base 10, for v > 0: 10 ** ceil(ln v / ln 10), as computed there; past the
    doubles inf, with NumPy's overflow warning"""
    try:
        return 10.0 ** math.ceil(math.log(v) / math.log(10.0))
    except OverflowError:
        import warnings
        warnings.warn("overflow encountered in scalar power", RuntimeWarning, stacklevel=5)
        return math.inf


def _mpl_log_autoscale_fixed(lo, hi, minpos, margin, stickies=()):
    """matplotlib's autoscaling of a log axis with its ticks set, from its data limits (None: no data) and their
    smallest positive value: the fixed locator's nonsingular is a linear axis's, so a limit at or below 0 is no
    sticky bound's when LogTransform's domain then moves it to minpos (ported from matplotlib, NOTICE.md)"""
    lo, hi = _mpl_nonsingular(-math.inf if lo is None else lo, math.inf if hi is None else hi, 0.05)
    lob, hib = _mpl_sticky_bounds(lo, hi, [v for v in stickies if v > 0] if margin else ())
    minpos = 1e-300 if minpos is None else minpos
    lt, ht = math.log10(lo if lo > 0 else minpos), math.log10(hi if hi > 0 else minpos)
    d = (ht - lt) * margin

    def exp10(v):
        try:
            return math.exp(v * math.log(10.0))
        except OverflowError:
            return math.inf
    lo, hi = exp10(lt - d), exp10(ht + d)
    if lob is not None:
        lo = max(lo, lob)
    if hib is not None:
        hi = min(hi, hib)
    return _mpl_nonsingular(lo, hi, 0.001)


def _mpl_round_log_view(lo, hi, axis):
    """round_numbers on a log view (matplotlib's LogLocator.view_limits): out to the decades. An upper decade past
    the doubles is matplotlib's ValueError from set_xlim; a lower one below them (0.0) matplotlib ignores, keeping
    the view before this autoscale, which isn't kept here: refused"""
    lo, hi = _mpl_decade_le(lo), _mpl_decade_ge(hi)
    if math.isinf(hi):
        raise ValueError("Axis limits cannot be NaN or Inf")
    if lo == 0.0:
        raise NotImplementedError("axes.autolimit_mode 'round_numbers' on a log %s axis whose data reach below "
                                  "1e-323 (the decade below rounds to 0) is not supported by Sagebrush's matplotlib"
                                  % axis)
    return lo, hi


def _mpl_log_autoscale(lo, hi, margin, stickies=(), warned=None, key=""):
    """matplotlib's autoscaling of a log axis from its positive data limits: LogLocator.nonsingular (no positive
    data 1 to 10; a single value the decades around it, the data's smallest where the decade below underflows),
    then the margins in log10 space, not past a positive sticky value (with a margin); a range still not finite 1
    to 10, and equal limits the decades around them with the identical-limits warning, as matplotlib's"""
    import warnings

    def once(k, message, category):
        # (warned: the set of warnings given, by key, until the data or scale changes)
        if warned is None or k not in warned:
            warnings.warn(message, category, stacklevel=3)
            if warned is not None:
                warned.add(k)
    def power_overflow():
        once(key + " power", "overflow encountered in scalar power", RuntimeWarning)
    if lo is None or hi is None:
        lo, hi = 1.0, 10.0
    minpos = lo  # (the smallest positive value: LogLocator's minpos)
    if lo == hi:
        lo, hi = _mpl_decade_less(lo), _mpl_decade_greater(hi, power_overflow)
    if lo <= 0:  # (the decade below a tiny value underflowing: the value itself)
        lo = minpos
    # (sticky values only with a margin, as matplotlib's autoscale_view collects them)
    lob, hib = _mpl_sticky_bounds(lo, hi, [v for v in stickies if v > 0] if margin else ())
    if True:
        # (matplotlib's LogTransform there and back, a zero margin too (its delta 0): log10, then exp(v ln 10), its
        # inverse for base 10; past the doubles numpy's exp is inf, with its warning)
        lt, ht = math.log10(lo), math.log10(hi)
        d = (ht - lt) * margin

        def exp10(v):
            try:
                return math.exp(v * math.log(10.0))
            except OverflowError:
                once(key, "overflow encountered in exp", RuntimeWarning)
                return math.inf
        lo, hi = exp10(lt - d), exp10(ht + d)
        if lo <= 0:  # (exp underflowing to 0: LogLocator.nonsingular's smallest positive value)
            lo = minpos
    if lob is not None:
        lo = max(lo, lob)
    if hib is not None:
        hi = min(hi, hib)
    if not (math.isfinite(lo) and math.isfinite(hi)):
        # (LogLocator.view_limits: a range not finite is 1 to 10)
        return 1.0, 10.0
    if lo == hi:
        # (LogLocator.view_limits' nonsingular, the decades around them; then, if they are still equal, set_xlim's
        # identical-limits warning and its nonsingular again, as matplotlib's autoscale_view goes)
        lo, hi = _mpl_decade_less(lo), _mpl_decade_greater(hi, power_overflow)
        if lo == hi:
            once(key[:1] + " identical", "Attempting to set identical low and high %slims makes transformation "
                 "singular; automatically expanding." % key[:1], UserWarning)
            lo, hi = _mpl_decade_less(lo), _mpl_decade_greater(hi, power_overflow)
    return lo, hi


def _mpl_nonsingular(vmin, vmax, expander, tiny=1e-15):
    """matplotlib.transforms.nonsingular: a range widened when it is (nearly)
    a point; not finite: -expander to expander (ported from matplotlib,
    NOTICE.md)"""
    if not (math.isfinite(vmin) and math.isfinite(vmax)):
        return -expander, expander
    if vmax < vmin:
        vmin, vmax = vmax, vmin
    maxabs = max(abs(vmin), abs(vmax))
    if maxabs < (1e6 / tiny) * 2.2250738585072014e-308:
        return -expander, expander
    if vmax - vmin <= maxabs * tiny:
        if vmax == 0 and vmin == 0:
            return -expander, expander
        return vmin - expander * abs(vmin), vmax + expander * abs(vmax)
    return vmin, vmax


def _mpl_sticky_bounds(lo, hi, stickies):
    """matplotlib's autoscale_view sticky bounds: the largest sticky value below lo (within 1e-5 of the span) and
    the smallest at or above hi, which the margins can't cross (a bar's base)"""
    tol = 1e-5 * abs(hi - lo)
    st = sorted(stickies)
    below = [v for v in st if v < lo + tol]
    above = [v for v in st if v >= hi - tol]
    return (below[-1] if below else None), (above[0] if above else None)


def _mpl_autoscale(lo, hi, margin, stickies=(), nonfinite=False):
    """matplotlib's autoscaled view of the data range lo..hi (None: no data):
    the locator's nonsingular, the margins (not past a sticky value), then
    its view_limits'.  No data is 0 to 1, the view never autoscaled; nonfinite:
    plotted data without a finite point, which autoscales from (-inf, inf),
    -0.05 to 0.05 before the margins, as matplotlib's"""
    if lo is None:
        if not nonfinite:
            return 0.0, 1.0
        lo, hi = -math.inf, math.inf
    lo, hi = _mpl_nonsingular(lo, hi, 0.05)
    # (sticky values only with a margin, as matplotlib's autoscale_view collects them)
    lob, hib = _mpl_sticky_bounds(lo, hi, stickies if margin else ())
    d = (hi - lo) * margin
    if not math.isfinite(d):
        d = 0.0
    lo, hi = lo - d, hi + d
    if lob is not None:
        lo = max(lo, lob)
    if hib is not None:
        hi = min(hi, hib)
    return _mpl_nonsingular(lo, hi, 1e-12, 1e-13)


def _mpl_log_set_lim(lo, hi):
    """matplotlib's Axis._set_lim on a log axis: equal limits widened to the decades around them (LogLocator's
    nonsingular), the order kept"""
    if lo is None:
        return _range(lo, hi, True)
    if lo == hi and lo > 0:
        return _mpl_decade_less(lo), _mpl_decade_greater(hi)
    return lo, hi


def _mpl_set_lim(lo, hi):
    """matplotlib's Axis._set_lim: a degenerate range widened by 5%, the
    order (an inverted axis) kept"""
    a, b = _mpl_nonsingular(lo, hi, 0.05)
    return (b, a) if lo > hi else (a, b)


# matplotlib's AutoLocator: MaxNLocator's steps 1, 2, 2.5, 5, 10, as its
# "staircase" one decade either side
_MPL_STEPS = (0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10, 20)


def mpl_ticks(vmin, vmax, nbins, three_d=False, round_numbers=False):
    """The ticks matplotlib's AutoLocator puts on an axis from vmin to vmax
    with room for `nbins` intervals (MaxNLocator.tick_values with at least
    two ticks in range; ported from matplotlib.ticker, NOTICE.md), including
    the ticks just outside the range, as its get_xticks() lists them.  three_d:
    an axis of a 3-D Axes, whose raw step matplotlib takes 23/24 of (ported from
    Matplotlib 3.11.1's tick locator, matplotlib License, PSF-based)."""
    vmin, vmax = _mpl_nonsingular(min(vmin, vmax), max(vmin, vmax), 1e-13, 1e-14)
    dv = vmax - vmin
    if not math.isfinite(dv):  # (a span past the doubles: matplotlib's numpy.arange fails)
        raise ValueError("arange: cannot compute length")
    meanv = (vmax + vmin) / 2
    offset = 0 if abs(meanv) / dv < 100 else math.copysign(10 ** (math.log10(abs(meanv)) // 1), meanv)
    scale = 10 ** (math.log10(dv / nbins) // 1)
    _vmin, _vmax = vmin - offset, vmax - offset
    steps = [s * scale for s in _MPL_STEPS]
    raw = (_vmax - _vmin) / nbins
    if three_d:
        raw = raw * 23 / 24
    # (axes.autolimit_mode 'round_numbers': only a step whose nbins intervals from the floored start reach the end)
    large = [i for i, s in enumerate(steps) if s >= raw and (not round_numbers or (_vmin // s) * s + s * nbins >= _vmax)]
    istep = large[0] if large else len(steps) - 1
    if offset:  # (more slop when the offset is large for the step)
        tol = lambda step: min(0.4999, max(1e-10, 10 ** (math.log10(abs(offset) / step) - 12)))
    else:
        tol = lambda step: 1e-10
    for step in steps[istep::-1]:
        best_vmin = (_vmin // step) * step
        d, m = divmod(_vmin - best_vmin, step)
        low = d + 1 if abs(m / step - 1) < tol(step) else d
        d, m = divmod(_vmax - best_vmin, step)
        high = d if abs(m / step) < tol(step) else d + 1
        ticks = [k * step + best_vmin for k in _frange(low, high + 1)]
        if sum(1 for t in ticks if _vmin <= t <= _vmax) >= 2:
            break
    return [t + offset for t in ticks]


def _frange(a, b):
    # (numpy.arange(a, b) of floats with step 1)
    out, k = [], 0
    while a + k < b:
        out.append(a + k)
        k += 1
    return out


def _p10(e):
    """10.0 ** e as numpy's power gives it: inf past the doubles (Python's raises), 0 below them"""
    try:
        return 10.0 ** e
    except OverflowError:
        return math.inf


def _np_round(v, d):
    # (numpy.round of a float to d >= 0 decimals: rint(v * 10**d) / 10**d; Python's round of a float is rint; a
    # scale past the doubles gives numpy's NaN (inf / inf, or 0 * inf))
    p = _p10(d)
    if not math.isfinite(p):
        return math.nan
    return round(v * p) / p


def _mpl_format_data(value):
    # (ScalarFormatter.format_data: the offset's text, a significand and its power of ten; the offset is a NumPy
    # float there, so round is numpy's, rint(v 10**10) / 10**10, not Python's correctly rounded one)
    e = math.floor(math.log10(abs(value)))
    s = _np_round(value / 10 ** e, 10)
    sig = ("%d" if s % 1 == 0 else "%1.10g") % s
    return sig if e == 0 else "%se%d" % (sig, e)


def _mpl_scalar_format(vals, vmin=None, vmax=None):
    """matplotlib's ScalarFormatter (its defaults: an offset from 4 shared leading digits, scientific notation
    outside 1e-5..1e6, ported from matplotlib.ticker, NOTICE.md): the ticks' labels and the offset text written
    at the axis's end ('1e\u221210', '+1e9', ''), from the ticks and the view interval (vmin, vmax)"""
    locs = [float(v) for v in vals]
    if not locs:
        return [], ""
    if vmin is None or vmax is None:
        vmin, vmax = min(locs), max(locs)
    view = (float(vmin), float(vmax))
    vmin, vmax = sorted(view)
    inview = [v for v in locs if vmin <= v <= vmax]
    # (_compute_offset)
    offset = 0.0
    if inview:
        lmin, lmax = min(inview), max(inview)
        if not (lmin == lmax or lmin <= 0 <= lmax):
            abs_min, abs_max = sorted([abs(lmin), abs(lmax)])
            sign = math.copysign(1, lmin)
            oom_max = float(math.ceil(math.log10(abs_max)))
            oom = oom_max
            while abs_min // _p10(oom) == abs_max // _p10(oom) and oom > -400:
                oom -= 1
            oom += 1
            if (abs_max - abs_min) / _p10(oom) <= 1e-2:
                oom = oom_max
                while not (abs_max // _p10(oom) - abs_min // _p10(oom) > 1) and oom > -400:
                    oom -= 1
                oom += 1
            offset = sign * (abs_max // _p10(oom)) * _p10(oom) if abs_max // _p10(oom) >= 10 ** 3 else 0.0
    # (_set_order_of_magnitude, limits (-5, 6))
    order = 0
    if inview:
        if offset:
            o = math.floor(math.log10(vmax - vmin))
        else:
            val = max(abs(v) for v in inview)
            o = 0 if val == 0 else math.floor(math.log10(val))
        order = o if (o <= -5 or o >= 6) else 0
    # (_set_format: the decimals the scaled ticks need)
    _locs = locs + list(view) if len(locs) < 2 else locs
    scaled = [(v - offset) / 10.0 ** order for v in _locs]
    rng = max(scaled) - min(scaled)
    if rng == 0:
        rng = max(abs(v) for v in scaled)
    if rng == 0:
        rng = 1
    if len(locs) < 2:
        scaled = scaled[:-2]
    r_oom = int(math.floor(math.log10(rng)))
    sig = max(0, 3 - r_oom)
    thresh = 1e-3 * _p10(r_oom)
    while sig >= 0:
        if max(abs(v - _np_round(v, sig)) for v in scaled) < thresh:
            sig -= 1
        else:
            break
    sig += 1
    fmt = "%1." + str(sig) + "f"
    labels = []
    for v in locs:
        xp = (v - offset) / (10.0 ** order)
        if abs(xp) < 1e-8:
            xp = 0
        labels.append((fmt % xp).replace("-", "\u2212"))
    text = ""
    if order or offset:
        off = ""
        if offset:
            off = _mpl_format_data(offset)
            if offset > 0:
                off = "+" + off
        text = (("1e%d" % order if order else "") + off).replace("-", "\u2212")
    return labels, text


def _strfmt_labels(fmt, vals):
    """the labels a format string gives the ticks vals, as matplotlib's colorbar format= makes its formatter: '%'
    formatting (FormatStrFormatter, its hyphen kept) unless the string can't format 0, then str.format with x and
    pos (StrMethodFormatter, its minus signs U+2212)"""
    try:
        fmt % 0
    except (TypeError, ValueError):
        try:
            from matplotlib import rcParams
            minus = "\u2212" if rcParams["axes.unicode_minus"] else "-"
        except Exception:
            minus = "\u2212"
        return [fmt.format(x=v, pos=i).replace("-", minus) for i, v in enumerate(vals)]
    return [fmt % v for v in vals]


def _mpl_labels(vals, vmin=None, vmax=None):
    """Tick labels as matplotlib's ScalarFormatter writes them (_mpl_scalar_format), without the offset text"""
    return _mpl_scalar_format(vals, vmin, vmax)[0]


def _mpl_log_format(locs, vmin, vmax):
    """matplotlib's LogFormatterSciNotation (base 10, its defaults) of the ticks locs with the view vmin..vmax, as
    mathtext: a decade 10^k, another value c x 10^k, or '' where its sublabels leave it out (only decades when the
    view crosses more than one; else 1, 2, 3, 4, 6 times a power when it spans more than 0.4 decades; else all)"""
    vmin, vmax = sorted((vmin, vmax))
    if vmin <= 0:
        sub = {1}
    else:
        lmin, lmax = math.log(vmin, 10), math.log(vmax, 10)
        numticks = math.floor(lmax) - math.floor(math.nextafter(lmin, -math.inf))
        if numticks > 1:
            sub = {1}
        elif abs(lmax - lmin) > 0.4:
            sub = {1, 2, 3, 4, 6, 10}
        else:
            sub = set(range(1, 11))
    out = []
    for x in locs:
        if x == 0:
            out.append("$\\mathdefault{0}$")
            continue
        sign, x = ("-" if x < 0 else ""), abs(x)
        fx = math.log(x) / math.log(10)
        decade = abs(fx - round(fx)) < 1e-10
        exponent = round(fx) if decade else math.floor(fx)
        if round(10 ** (fx - exponent)) not in sub:
            out.append("")
        elif decade:
            out.append("$\\mathdefault{%s10^{%d}}$" % (sign, round(fx)))
        else:
            coeff = 10.0 ** (fx - exponent)
            if abs(coeff - round(coeff)) < 1e-10:
                coeff = round(coeff)
            out.append("$\\mathdefault{%s%g\\times10^{%d}}$" % (sign, coeff, exponent))
    return out


def _mathdefault_svg(s):
    """SVG of a tick label _mpl_log_format writes: c x 10 with the power raised, as _pow10_label draws 10^k"""
    import re
    m = re.match(r"\$\\mathdefault\{(-?)(?:([^\\{}]*)\\times)?10\^\{(-?\d+)\}\}\$$", s)
    if not m:
        return re.sub(r"\$\\mathdefault\{(.*)\}\$$", r"\1", s).replace("-", "\u2212")
    sign, coeff, k = m.group(1), m.group(2), int(m.group(3))
    head = ("\u2212" if sign else "") + (coeff.replace("-", "\u2212") + "\u00d7" if coeff else "")
    return head + '10<tspan font-size="70%%" dy="-0.55em">%s</tspan><tspan dy="0.385em">\u200b</tspan>' % (
        ("\u2212%d" % -k) if k < 0 else k)


def _log_ticks(lo, hi):
    a, b = math.floor(math.log10(lo) + 1e-9), math.ceil(math.log10(hi) - 1e-9)
    return [10.0 ** k for k in range(a, b + 1) if lo * (1 - 1e-9) <= 10.0 ** k <= hi * (1 + 1e-9)]


def _pow10_label(v):
    # (as matplotlib: 10 with the exponent raised)
    k = int(round(math.log10(v)))
    return '10<tspan font-size="70%%" dy="-0.55em">%s</tspan><tspan dy="0.385em">\u200b</tspan>' % (("\u2212%d" % -k) if k < 0 else k)


class Panel:
    """One set of axes: primitives plus options.

    Options: title, title_weight, subtitle ((text, weight), a line under the title),
    markup (an object whose svg(text, size) and plain(text) render the text
    given (titles, labels, legends, tick labels, texts) instead of $...$ math),
    xlabel, ylabel, xmin, xmax, ymin, ymax, xscale/yscale
    ('linear' or 'log'), grid, legend (None: when labels exist; False: never),
    legend_loc, aspect_ratio (1 for equal scales), frame (a box with ticks,
    matplotlib style) or Sage's axes crossing at the origin, axes (False:
    none), xticks/yticks (positions), xticklabels/yticklabels, margins.
    With autoscale 'matplotlib', log axes autoscale as matplotlib's unless
    log_autoscale is 'domain' (MATLAB's log-domain rule); log_warned, a set,
    holds the warnings matplotlib gives once ("x" for no positive values,
    "x overflow"), until the data or the scale changes.  undrawn_prims:
    primitives not drawn that count for the data range (invisible artists).

    Colors (CSS; each absent one is the page's text color, so the plot
    follows a light or dark theme): facecolor (the plot area's background),
    edgecolor and frame_width (the frame), grid_color, grid_dash (an SVG
    dasharray), grid_width, grid_alpha, grid_above (the grid over the
    data), xtick_color/ytick_color (ticks and their labels; tick_colors:
    each part's own; tick_geo: their lengths, widths, directions and pads), label_color
    (axis labels), title_color.
    """

    def __init__(self, primitives=None, **options):
        self.primitives = list(primitives or [])
        self.options = options

    def data_bbox(self, boxes=None):
        """(xmin, xmax, ymin, ymax) of the primitives' data, None where none
        has any (an axhline has a y only), or None; boxes: each of
        _data_prims()'s bbox(), where the caller has them"""
        if boxes is None:
            boxes = [p.bbox() for p in self._data_prims()]
        boxes = [b for b in boxes if b is not None]
        if not boxes:
            return None

        def side(i, f):
            vals = [b[i] for b in boxes if b[i] is not None]
            return f(vals) if vals else None
        return (side(0, min), side(1, max), side(2, min), side(3, max))

    def _data_prims(self):
        # (the primitives drawn, and those not drawn that still count for the data limits: invisible artists, as
        # matplotlib's data limits keep them; option undrawn_prims)
        # (a collection added with autolim=False: drawn, not in the data limits; option nolimits)
        return [p for p in list(self.primitives) + list(self.options.get("undrawn_prims") or ()) if not p.options.get("nolimits")]

    def log_values(self):
        """(xs, ys): the positive data values of each log axis, as matplotlib's autoscaling of one reads them"""
        o = self.options
        prims = self._data_prims()
        return self._log_values(prims, [p.bbox() for p in prims], o.get("xscale") == "log", o.get("yscale") == "log",
                                o.get("log_autoscale") != "domain")[:2]

    def _log_values(self, prims, boxes, xlog, ylog, mlog):
        # (only positive values have a place on a log axis: each coordinate dropped on its own, as matplotlib's
        # minpos data limits, so a point's other coordinate still counts on its axis)
        xs, ys = [], []
        # (whether each axis has data at all, positive or not: matplotlib warns when none of it is positive)
        had = [False, False]
        for p, b in zip(prims, boxes):
            if isinstance(p, Rects):
                # (a rectangle with a corner not finite adds nothing, as matplotlib's path of it)
                pts = [(x + dx, y + dy) for x, y, w, h in p._placed()
                       if all(math.isfinite(v) for v in (x, y, x + w, y + h)) for dx in (0, w) for dy in (0, h)]
            elif mlog and (isinstance(p, (AxLine, Image)) or hasattr(p, "_lim_values")):
                # (an image's extent, a reference line's value and the points update_datalim gave are data limits on a log
                # axis too, each coordinate on its own, as matplotlib's)
                given = getattr(p, "_lim_values", None)
                for i, vals, log in ((0, xs, xlog), (2, ys, ylog)):
                    if b is not None and b[i] is not None:
                        had[i // 2] = had[i // 2] or getattr(p, "_lim_had", (True, True))[i // 2]
                        vals.extend(v for v in (given[i // 2] if given else (b[i], b[i + 1])) if log and v > 0)
                continue
            else:
                # (a line whose data was replaced after it was plotted: its data limits those it was plotted with,
                # as matplotlib's dataLim, option _plotted_xs/_plotted_ys)
                pts = zip(getattr(p, "_plotted_xs", getattr(p, "xs", ())), getattr(p, "_plotted_ys", getattr(p, "ys", ())))
            for x, y in pts:
                if x is not None and y is not None:
                    if not mlog:
                        # (other front ends: a point with either coordinate out of a log domain left out)
                        if xlog and x <= 0 and not isinstance(p, Rects) or ylog and y <= 0 and not isinstance(p, Rects):
                            continue
                        if not (xlog and x <= 0):
                            xs.append(x)
                        if not (ylog and y <= 0):
                            ys.append(y)
                        continue
                    if not (math.isfinite(x) and math.isfinite(y)):
                        continue
                    had[0] = had[1] = True
                    if xlog and x > 0:
                        xs.append(x)
                    if ylog and y > 0:
                        ys.append(y)
        return xs, ys, had

    def ranges(self, w, h):
        o = self.options
        xlog, ylog = o.get("xscale") == "log", o.get("yscale") == "log"
        # (matplotlib's log autoscaling, unless a front end keeps the log-domain rule: log_autoscale "domain")
        mlog = o.get("autoscale") == "matplotlib" and o.get("log_autoscale") != "domain"
        # (each primitive's box once: the data's box and the checks below read it, a line's a walk of its points)
        prims = self._data_prims()
        boxes = [p.bbox() for p in prims]
        bb = self.data_bbox(boxes)
        xlo, xhi, ylo, yhi = raw = bb if bb else (None, None, None, None)
        if xlog or ylog:
            xs, ys, had = self._log_values(prims, boxes, xlog, ylog, mlog)
            if not mlog:
                if xs and ys:
                    xlo, xhi, ylo, yhi = min(xs), max(xs), min(ys), max(ys)
            else:
                if xlog:
                    xlo, xhi = (min(xs), max(xs)) if xs else (None, None)
                if ylog:
                    ylo, yhi = (min(ys), max(ys)) if ys else (None, None)
                # (data, none of it positive: matplotlib's warning, once until the data or scale changes)
                warned = o.get("log_warned")
                for a, log, vals, h in (("x", xlog, xs, had[0]), ("y", ylog, ys, had[1])):
                    # (only when the axis autoscales: limits set, or a shared axis's, give no warning)
                    if o.get(a + "min") is not None or o.get(a + "max") is not None or o.get(a + "ticks") is not None \
                            or o.get("_" + a + "linloc"):
                        continue
                    if log and h and not vals and (warned is None or a not in warned):
                        import warnings
                        warnings.warn("Data has no positive values, and therefore cannot be log-scaled.", UserWarning, stacklevel=2)
                        if warned is not None:
                            warned.add(a)
        m = o.get("margins", 0.0)
        # (each axis's own margin where set, as autoscale(tight=True) sets it to 0; else the shared one)
        m_x = o.get("xmargin", m) if o.get("xmargin") is not None else m
        m_y = o.get("ymargin", m) if o.get("ymargin") is not None else m
        # (matplotlib's autoscaling of a linear axis: a degenerate range
        # widened by 5%, then the margins; an axis without data is 0 to 1)
        mpl = o.get("autoscale") == "matplotlib"
        mx, my = mpl and not xlog, mpl and not ylog
        # (sticky values, as a bar's base: the margins stop there, as matplotlib's sticky edges)
        sx, sy = o.get("xsticky") or (), o.get("ysticky") or ()
        # (a line, markers, bars or patches without a finite point: matplotlib autoscales from nothing finite)
        # (a reference line asked to autoscale its axis without a finite value: that axis too)
        nonfinite = mpl and any(isinstance(p, (Line, Points, Rects, Polygon, Patches, Segments, Quiver)) and b is None
                                and not p.options.get("nodata") for p, b in zip(prims, boxes))
        # (an inverted axis is a view set: data without a finite value keeps it, as matplotlib's mutated viewLim)
        # (a plot that made no line asks to autoscale too, as matplotlib's plot always does: that axis from nothing)
        nf = [(nonfinite or (mpl and o.get(a + "autoscale_empty"))
               or (mpl and any(isinstance(p, AxLine) and p.vertical == (a == "x") and b is None
                               and p.options.get("autoscale_request") for p, b in zip(prims, boxes))))
              and not o.get(a + "invert") for a in ("x", "y")]
        if mx:
            xlo, xhi = _mpl_autoscale(xlo, xhi, m_x, sx, nf[0])
        if my:
            ylo, yhi = _mpl_autoscale(ylo, yhi, m_y, sy, nf[1])
        if o.get("autolimit_round") and not o.get("_tight"):
            # (axes.autolimit_mode 'round_numbers': the autoscaled view out to its outer ticks, as matplotlib's
            # MaxNLocator.view_limits, with the axis's own number of ticks; not with ticks set, as its FixedLocator's
            # view_limits rounds nothing)
            bins = o.get("tick_bins") or {}
            if mx and o.get("xticks") is None and xlo is not None and xhi is not None \
                    and o.get("xmin") is None and o.get("xmax") is None:
                t = mpl_ticks(min(xlo, xhi), max(xlo, xhi), bins.get("x") or 9, round_numbers=True)
                xlo, xhi = t[0], t[-1]
            if my and o.get("yticks") is None and ylo is not None and yhi is not None \
                    and o.get("ymin") is None and o.get("ymax") is None:
                t = mpl_ticks(min(ylo, yhi), max(ylo, yhi), bins.get("y") or 9, round_numbers=True)
                ylo, yhi = t[0], t[-1]
        # (an axis whose limits are both set doesn't autoscale: none of its warnings)
        if mlog and xlog:
            if o.get("xmin") is None or o.get("xmax") is None:
                if o.get("xticks") is not None or o.get("_xlinloc"):
                    xlo, xhi = _mpl_log_autoscale_fixed(*raw[:2], xlo, m_x, sx)
                else:
                    xlo, xhi = _mpl_log_autoscale(xlo, xhi, m_x, sx, o.get("log_warned"), "x overflow")
                if o.get("autolimit_round") and not o.get("_tight") and o.get("xticks") is None \
                        and xlo > 0 and xhi > 0:
                    # (round_numbers: out to the decades, as matplotlib's LogLocator.view_limits; not when tight)
                    if o.get("_xlinloc"):  # (a linear scale's locator left on it: out to its ticks)
                        t = mpl_ticks(xlo, xhi, (o.get("tick_bins") or {}).get("x") or 9, round_numbers=True)
                        xlo, xhi = t[0], t[-1]
                    else:
                        xlo, xhi = _mpl_round_log_view(xlo, xhi, "x")
            m_x = 0.0
        if mlog and ylog:
            if o.get("ymin") is None or o.get("ymax") is None:
                if o.get("yticks") is not None or o.get("_ylinloc"):
                    ylo, yhi = _mpl_log_autoscale_fixed(*raw[2:], ylo, m_y, sy)
                else:
                    ylo, yhi = _mpl_log_autoscale(ylo, yhi, m_y, sy, o.get("log_warned"), "y overflow")
                if o.get("autolimit_round") and not o.get("_tight") and o.get("yticks") is None \
                        and ylo > 0 and yhi > 0:
                    # (round_numbers: out to the decades, as matplotlib's LogLocator.view_limits; not when tight)
                    if o.get("_ylinloc"):  # (a linear scale's locator left on it: out to its ticks)
                        t = mpl_ticks(ylo, yhi, (o.get("tick_bins") or {}).get("y") or 9, round_numbers=True)
                        ylo, yhi = t[0], t[-1]
                    else:
                        ylo, yhi = _mpl_round_log_view(ylo, yhi, "y")
            m_y = 0.0
        if m_x and xlo is not None and not mx:
            if xlog:
                f = (xhi / xlo) ** m_x
                xlo, xhi = xlo / f, xhi * f
            else:
                d = (xhi - xlo) * m_x
                xlo, xhi = xlo - d, xhi + d
        if m_y and ylo is not None and not my:
            if ylog:
                f = (yhi / ylo) ** m_y
                ylo, yhi = ylo / f, yhi * f
            else:
                d = (yhi - ylo) * m_y
                ylo, yhi = ylo - d, yhi + d
        # (matplotlib's linear axes keep its limits: not the guard below,
        # which widens tiny spans)
        if not mx:
            xlo, xhi = _range(xlo, xhi, xlog)
        if not my:
            ylo, yhi = _range(ylo, yhi, ylog)
        for k, v in (("xmin", "xlo"), ("xmax", "xhi"), ("ymin", "ylo"), ("ymax", "yhi")):
            if o.get(k) is not None:
                val = float(o[k])
                if v == "xlo":
                    xlo = val
                elif v == "xhi":
                    xhi = val
                elif v == "ylo":
                    ylo = val
                else:
                    yhi = val
        xlo, xhi = _mpl_set_lim(xlo, xhi) if mx else _mpl_log_set_lim(xlo, xhi) if mlog and xlog else _range(xlo, xhi, xlog)
        ylo, yhi = _mpl_set_lim(ylo, yhi) if my else _mpl_log_set_lim(ylo, yhi) if mlog and ylog else _range(ylo, yhi, ylog)
        # (matplotlib's invert_xaxis/invert_yaxis of an autoscaled axis)
        if o.get("xinvert"):
            xlo, xhi = xhi, xlo
        if o.get("yinvert"):
            ylo, yhi = yhi, ylo
        ar = o.get("aspect_ratio")
        # (fit_aspect: the box takes the shape, the limits stay, as
        # matplotlib's adjustable='box'; autoscaled limits too, W04)
        boxed = bool(o.get("fit_aspect"))
        if ar not in (None, "automatic", "auto") and not xlog and not ylog and not boxed:
            ar = float(ar)
            # (an inverted axis keeps its direction: the spans' signs)
            gx, gy = (1.0 if xhi > xlo else -1.0), (1.0 if yhi > ylo else -1.0)
            sx, sy = w / abs(xhi - xlo), h / (abs(yhi - ylo) * ar)
            if sx > sy:
                c, half = (xlo + xhi) / 2, w / sy / 2
                xlo, xhi = c - gx * half, c + gx * half
            else:
                c, half = (ylo + yhi) / 2, h / (sx * ar) / 2
                ylo, yhi = c - gy * half, c + gy * half
        return xlo, xhi, ylo, yhi, xlog, ylog

    def _font(self, a, what):
        """the font size (pixels) of axis a's tick labels ("tick") or label ("label"): its own (xtick_size), else both
        axes' (tick_size)"""
        o = self.options
        own = o.get("%s%s_size" % (a, what))
        return float(own if own is not None else o.get(what + "_size", 10.5 if what == "tick" else 12))

    def ticks(self, lo, hi, log, positions, labels, target, axis="x"):
        mpl = self.options.get("tick_format") == "matplotlib"
        # (matplotlib's offset text for this axis, '1e-10' or '+1e9', drawn at its end; none unless formatted)
        if not hasattr(self, "_offset_text"):
            self._offset_text = {}
        self._offset_text[axis] = ""
        # (every major tick, those outside the view too: the minor ticks at one aren't drawn)
        if not hasattr(self, "_majors"):
            self._majors = {}
        self._majors[axis] = []
        bins = (self.options.get("tick_bins") or {}).get(axis)
        lo, hi = min(lo, hi), max(lo, hi)  # (an inverted axis has the same ticks)
        mk = self.options.get("markup")
        size = self._font(axis, "tick")
        bold = self.options.get(axis + "tick_weight") == "bold"
        rich = lambda s: mk.svg(s, size) if mk else _rich(s, bold)
        if positions is not None:
            pos = [float(v) for v in positions]
            self._majors[axis] = pos
            strfmt = self.options.get(axis + "tick_strfmt")
            if labels is not None:
                labs = [rich(s) for s in labels]
            elif strfmt is not None:
                # (a colorbar's format=: its formatter's labels)
                labs = [rich(s) for s in _strfmt_labels(strfmt, pos)]
            elif mpl and log:
                # (matplotlib's LogFormatterSciNotation for the ticks set)
                labs = [_mathdefault_svg(s) for s in _mpl_log_format(pos, lo, hi)]
            elif mpl:
                labs, self._offset_text[axis] = _mpl_scalar_format(pos, lo, hi)
            else:
                step = min((abs(b - a) for a, b in zip(pos, pos[1:]) if b != a), default=None)
                labs = [_num(v, step) for v in pos]
            return [(v, s) for v, s in zip(pos, labs) if lo - 1e-9 * abs(hi - lo) <= v <= hi + 1e-9 * abs(hi - lo)]
        seq = self.options.get(axis + "ticklabels_pos")
        located = self.options.get(axis + "locator_range")
        if log and located and self.options.get(axis + "tick_strfmt") is None:
            # (the locator's own range, where the axis is drawn from a tiny number instead of 0: its decades, with the
            # labels set by position or 10^k)
            from matplotlib._axes_geometry import _log_decades
            every = [10.0 ** k for k in _log_decades(located[0], located[1], self.options[axis + "tick_space"])]
            self._majors[axis] = every
            labs = [_pow10_label(t) for t in every] if seq is None else [rich(seq[i]) if i < len(seq) else "" for i in range(len(every))]
            return [(t, s) for t, s in zip(every, labs) if lo * (1 - 1e-9) <= t <= hi * (1 + 1e-9)]
        if log and mpl and seq is not None and self.options.get(axis + "tick_space") and lo > 0:
            # (labels set without ticks on a log axis: by position among its LogLocator's decades, those just
            # outside the view too, as matplotlib's FixedFormatter)
            from matplotlib._axes_geometry import _log_decades
            every = [10.0 ** k for k in _log_decades(lo, hi, self.options[axis + "tick_space"])]
            self._majors[axis] = every
            labs = [rich(seq[i]) if i < len(seq) else "" for i in range(len(every))]
            return [(t, s) for t, s in zip(every, labs) if lo * (1 - 1e-9) <= t <= hi * (1 + 1e-9)]
        strfmt = self.options.get(axis + "tick_strfmt")
        if log and strfmt is not None and self.options.get(axis + "tick_space") and lo > 0:
            # (a colorbar's format= on a log axis: its LogLocator's decades, those just outside the view too, as the
            # getters list them, each labelled by its position among them; those in the view drawn)
            from matplotlib._axes_geometry import _log_decades
            every = [10.0 ** k for k in _log_decades(*(located or (lo, hi)), self.options[axis + "tick_space"])]
            self._majors[axis] = every
            labs = [rich(x) for x in _strfmt_labels(strfmt, every)]
            return [(t, x) for t, x in zip(every, labs) if lo * (1 - 1e-9) <= t <= hi * (1 + 1e-9)]
        if log:
            t = _log_ticks(lo, hi)
            if len(t) >= 2:
                # (every major tick: the decades just outside the view too, as matplotlib's LogLocator gives them)
                self._majors[axis] = [t[0] / 10.0] + t + [t[-1] * 10.0]
                if strfmt is not None:
                    return list(zip(t, (rich(s) for s in _strfmt_labels(strfmt, t))))
                return [(v, _pow10_label(v)) for v in t]
        if bins and not log:
            # (matplotlib's AutoLocator, the ticks in the view, as its axis draws them)
            tol = (hi - lo) * 1e-10
            every = mpl_ticks(lo, hi, bins)
            self._majors[axis] = every
            if mpl and seq is not None:
                # (labels set without ticks: by position among the locator's ticks, as matplotlib's FixedFormatter)
                labs = [rich(seq[i]) if i < len(seq) else "" for i in range(len(every))]
                return [(t, s) for t, s in zip(every, labs) if lo - tol <= t <= hi + tol]
            if strfmt is not None:
                # (a colorbar's format=: its formatter's labels, no offset text)
                labs = [rich(x) for x in _strfmt_labels(strfmt, every)]
                return [(t, x) for t, x in zip(every, labs) if lo - tol <= t <= hi + tol]
            if mpl:
                # (formatted as the locator gives them, the ticks just outside the view too, as matplotlib's
                # formatter sees them: the decimals they need count; then the ones in the view drawn)
                labs, self._offset_text[axis] = _mpl_scalar_format(every, lo, hi)
                return [(t, s) for t, s in zip(every, labs) if lo - tol <= t <= hi + tol]
            return [(v, _num(v)) for v in every if lo - tol <= v <= hi + tol]
        ticks, step = nice_ticks(lo, hi, target)
        self._majors[axis] = ticks
        if mpl:
            labs, self._offset_text[axis] = _mpl_scalar_format(ticks, lo, hi)
            return list(zip(ticks, labs))
        return [(v, _num(v, step)) for v in ticks]

    @staticmethod
    def _label_width(s, ts, bold=False):
        """a tick label's width in pixels: as matplotlib's renderer measures DejaVu Sans (its metrics, where pyplot's
        are loaded), else 0.6 em a character"""
        t = _strip_tags(s)
        try:
            from matplotlib._tight_layout import text_metrics
            return text_metrics(t, ts * 0.72, 100, bold)[0]
        except Exception:
            return 0.6 * ts * len(t)

    def _tick_reach(self, a, kind="major"):
        # (tick_geo, matplotlib's tick_params length, width, direction and pad: how far out of the plot area axis a's
        # ticks end, and their labels begin, in points; None: as usual)
        g = (self.options.get("tick_geo") or {}).get((a, kind))
        if g is None:
            # (pyplot's panels: matplotlib's own distances then too)
            return None if self.options.get("text_measure") is None else (3.5, 7.0) if kind == "major" else (2.0, 5.4)
        out = g[0] * {"in": 0.0, "inout": 0.5, "out": 1.0}[g[2]]
        return out, out + g[3]

    def _tick_shift(self, a, kind="major"):
        # (how much farther from the plot area than usual (matplotlib's 7 points) its tick labels are, px)
        g = self._tick_reach(a, kind)
        return 0.0 if g is None else (g[1] - 7.0) * 100 / 72

    def _ytick_gap(self, kind="major"):
        # (the px between the plot area and the y tick labels: 6 usually, matplotlib's own distance with tick_geo)
        g = self._tick_reach("y", kind)
        return 6 if g is None else g[1] * 100 / 72

    def _xtick_base(self, ts, kind="major"):
        # (how far below the plot area the baseline of the x tick labels is, px, likewise)
        g = self._tick_reach("x", kind)
        return ts * 1.43 if g is None else g[1] * 100 / 72 + 0.76 * ts

    def _top_gap(self, ts, kind="major"):
        # (how far above the plot area the box of an x tick label drawn there ends, px)
        g = self._tick_reach("x", kind)
        return 0.7 * ts if g is None else g[1] * 100 / 72

    def _marks_reach(self, a, ticks):
        # (how far out of the plot area axis a's marks end, px; ticks: whether it has any major one)
        o, out = self.options, 0.0
        if ticks and o.get(a + "tick_marks") is not False:
            out = self._tick_reach(a)[0]
        if o.get(a + "minor") and o.get(a + "minor_marks") is not False:
            out = max(out, self._tick_reach(a, "minor")[0])
        return out * 100 / 72

    def _label_room(self, room, ticks=True):
        # (the room below or above the plot area the x label starts beyond, of the usual one: with the ticks and labels as
        # they are; ticks: whether there is any major one)
        if self._tick_reach("x") is None:
            return room if ticks else 4
        o, far = self.options, []
        if ticks and (o.get("xtick_labels") is not False or o.get("xaxis_side") == "top"):
            far.append(self._tick_shift("x"))
        if o.get("xminor") and o.get("xminor_labels") is not False and (
                any(o.get("xminor_seq") or ()) or any(s for _, s in o["xminor"])):
            far.append(self._tick_shift("x", "minor"))
        room = 7 * 100 / 72 + 1.05 * self._font("x", "tick")
        return max([room + v for v in far] + [self._marks_reach("x", ticks)])

    def _turned_extra(self, xt, lo, hi, log):
        # (how much farther down than upright ones the x tick labels shown (major, minor; those in the view) reach when
        # turned, px, less than 0 for short ones: a turned label's box is as high as matplotlib measures it)
        o, ts, extra = self.options, self._font("x", "tick"), []
        if not (_tick_angle(o.get("xtick_rotation")) or _tick_angle(o.get("xminor_rotation"))):
            return 0.0
        ends = sorted((lo, hi))
        slack = 1e-9 * (ends[1] - ends[0])
        for kind in ("tick", "minor"):
            rot = _tick_angle(o.get("x%s_rotation" % kind))
            if rot is None or (o.get("x%s_labels" % kind) is False and o.get("xaxis_side") != "top"):
                continue
            labs = xt if kind == "tick" else self._minor_labels(
                "x", getattr(self, "_majors", {}).get("x") or [v for v, _ in xt], lo, hi, log) if o.get("xminor") else []
            for v, s in labs:
                if s and ends[0] - slack <= v <= ends[1] + slack:
                    extra.append(self._turned_height(s, ts, rot, o.get("x%s_weight" % kind) == "bold") - 1.05 * ts if rot else 0.0)
        return max(extra, default=0.0)

    def _turned_height(self, s, ts, rot, bold=False):
        t = math.radians(rot)
        return self._drawn_width(s, ts, bold) * abs(math.sin(t)) + ts * abs(math.cos(t))

    def _top_label_svg(self, s, x, P, ts, rot, kind="major"):
        """an x tick label above the plot area, as matplotlib's label2: its box from 7 points (0.7 tick sizes) above
        the axes, turned by rot as a bottom label is, the turned box's bottom there"""
        gap = self._top_gap(ts, kind)
        if rot:
            t = math.radians(rot)
            H = self._label_width(s, ts, self.options.get("xtick_weight") == "bold") * abs(math.sin(t)) + 1.03 * ts * abs(math.cos(t))
            cy = P.top - gap - H / 2
            return '<text x="%s" y="%s" text-anchor="middle" dominant-baseline="central" transform="rotate(%s %s %s)">%s</text>' % (
                _fmt(x), _fmt(cy), _fmt(-rot), _fmt(x), _fmt(cy), s)
        return '<text x="%s" y="%s" text-anchor="middle">%s</text>' % (_fmt(x), _fmt(P.top - gap - 0.24 * ts), s)

    def _top_labels_room(self, xt, minor=()):
        """the height above the plot area x tick labels drawn above it take (labeltop, major and minor), as drawn: 0
        for none"""
        o = self.options
        ts = self._font("x", "tick")
        room = 0
        for on, labs, rot, heavy, far in (
                (o.get("xtick_labels_top"), [s for _, s in xt], o.get("xtick_rotation"), o.get("xtick_weight") == "bold", self._top_gap(ts)),
                (o.get("xminor_labels_top"), [s for _, s in minor if s], o.get("xminor_rotation"), o.get("xminor_weight") == "bold",
                 self._top_gap(ts, "minor"))):
            rot = float(rot or 0) % 360
            if not on or not labs or not math.isfinite(rot):
                continue
            t = math.radians(rot)
            w = max(self._label_width(s, ts, heavy) for s in labs)
            room = max(room, far + w * abs(math.sin(t)) + 1.03 * ts * abs(math.cos(t)))
        return room

    def _margins(self, x, y, w, h):
        """The panel's margins before its plot area is placed, inside the box (x, y, w, h): (top, bottom, guess,
        y ticks, room), room the top margin a y offset text needs (0 for none), which the panels of its row share"""
        o = self.options
        show_axes = o.get("axes", True)
        title, xlabel = o.get("title"), o.get("xlabel")
        ts, ls, tts = self._font("x", "tick"), self._font("x", "label"), float(o.get("title_size", 14))
        room = 0
        # margins around the plot area, for tick labels, axis labels and title
        sub = o.get("subtitle") if title else None
        sub_h = tts + 4 if sub else 0  # (the subtitle's line, under the title)
        top = 10 + (tts + 8 if title else 0) + sub_h
        if o.get("frame_hidden"):
            # (frameless, its ticks drawn (a pie's): room only for an axis with a tick in view, _axes_room)
            show_axes = self._axes_room("x", self.ranges(max(w - 70, 50), max(h - top - 8, 50)))
        bottom = (self._label_room(ts * 1.75) + (ls * 1.3 + 4 + self._label_far("x") if xlabel else 6)) if show_axes else 8
        right = 14
        guess = self.ranges(max(w - 70, 50), max(h - top - bottom, 50))
        if show_axes and not xlabel and o.get("tick_format") == "matplotlib":
            # (an x offset text ('1e-10', '+1e9') is drawn below the tick labels: room for it as for an x label)
            self.ticks(guess[0], guess[1], guess[4], o.get("xticks"), o.get("xticklabels"), 5)
            if getattr(self, "_offset_text", {}).get("x") and o.get("xtick_labels") is not False:
                # (its baseline 2.9 tick-label sizes below the axis, as drawn: room for its descent too, larger
                # tick labels included)
                bottom = max(self._label_room(ts * 1.75) + ls * 1.3 + 4, ts * 3.2 + self._tick_shift("x") + 2)
                guess = self.ranges(max(w - 70, 50), max(h - top - bottom, 50))
        if show_axes and o.get("xaxis_side") != "top" and (o.get("xtick_rotation") or o.get("xminor_rotation")):
            # (turned x tick labels: room for them, and for the axis label below them, but the plot keeps half its height;
            # what is left over reaches out of the box, as matplotlib's)
            xt = self.ticks(guess[0], guess[1], guess[4], o.get("xticks"), o.get("xticklabels"), 5)
            extra = min(self._turned_extra(xt, guess[0], guess[1], guess[4]), max(0.0, (h - top - bottom) / 2))
            if extra > 0:
                bottom += extra
                guess = self.ranges(max(w - 70, 50), max(h - top - bottom, 50))
        yt = self.ticks(guess[2], guess[3], guess[5], o.get("yticks"), o.get("yticklabels"), max(3, int(h / 70)), "y")
        if show_axes and o.get("tick_format") == "matplotlib" and getattr(self, "_offset_text", {}).get("y") \
                and o.get("ytick_labels") is not False:
            # (a y offset text ('1e-10') is drawn above the axis's top, its baseline 0.4 tick-label sizes up: room for
            # its height in the panel's own margin, clear of a title or the panel above; a panel too short for that
            # (the plot under 20 units) takes only what the figure above it doesn't give, its text reaching into the
            # space above, as matplotlib's may)
            need = self._font("y", "tick") * 1.4 + 2
            room = need if h - need - bottom >= 20 else need - y
        return top, bottom, guess, yt, room

    def margins(self, x, y, w, h):
        """(left, top, right, bottom): the room around the plot area that this
        panel's tick labels, axis labels and title take in the box (x, y, w,
        h); for matplotlib's exact axes (the box the plot area), none but a
        subtitle's line."""
        o = self.options
        ls, tts = self._font("y", "label"), float(o.get("title_size", 14))
        if o.get("exact"):
            return 0, (tts + 4 if o.get("title") and o.get("subtitle") else 0), 0, 0
        top, bottom, guess, yt, room = self._margins(x, y, w, h)
        if o.get("axes", True) and (o.get("xtick_labels_top") or o.get("xminor_labels_top")):
            # (labeltop: the room above the plot its x tick labels take, major and minor, as a top axis's)
            xt_guess = self.ticks(guess[0], guess[1], guess[4], o.get("xticks"), o.get("xticklabels"), 5)
            minor = []
            if o.get("xminor_labels_top") and o.get("xminor"):
                try:
                    minor = self._minor_labels("x", [v for v, _ in xt_guess], guess[0], guess[1], guess[4])
                except Exception:
                    minor = []
            top += self._top_labels_room(xt_guess, minor)
        lw = self._left_room(yt, guess[2], guess[3], guess[5])
        left = (lw + (ls + 6 + self._label_far("y") if o.get("ylabel") and not self._ylabel_lost(yt, guess[2], guess[3], guess[5]) else 0)) \
            if self._axes_room("y", guess) else 8
        right = self._twin_right(w, h, top, bottom)
        if self._axes_room(None, guess):
            left, right = self._sides(x, w, h, top, bottom, guess, yt, left, right)
        return left, max(top, room), right, self._turned_bottom(w, h, max(top, room), bottom, guess, yt)

    def _label_far(self, a):
        # (the room an axis label placed farther than usual (labelpad=, points) takes beyond the usual one's)
        return max(0.0, (self.options.get("label_far") or {}).get(a, 0.0))

    def _axes_room(self, a, guess):
        # (whether axis a's ticks (either's, a None) take room around the plot area: not when hidden; when frameless
        # with their ticks drawn (frame_hidden, a pie's), only for ticks in the view (guess, ranges'), so that one
        # set outside it leaves the pie as it was, as matplotlib's)
        o = self.options
        if not o.get("axes", True):
            return False
        if not o.get("frame_hidden"):
            return True
        if a is None:
            return self._axes_room("x", guess) or self._axes_room("y", guess)
        if o.get(a + "label"):
            return True  # (a frameless axis's label takes its room, ticks in view or not, as matplotlib's, #17038)
        lo, hi = sorted(guess[0:2] if a == "x" else guess[2:4])
        # (ticks with neither a mark nor a label drawn (tick_params bottom=False, labelbottom=False) take none)
        shown = lambda k: o.get(a + k + "_marks") is not False or o.get(a + k + "_labels") is not False
        vals = (list(o.get(a + "ticks") or []) if shown("tick") else []) + \
            ([v for v, _ in o.get(a + "minor") or []] if shown("minor") else [])
        return any(lo <= v <= hi for v in vals)

    def _ylabels_shown(self, angle=True):
        # (whether the major y tick labels are drawn: not when hidden (labelleft=False, a twin's or a colorbar's
        # labelright=False), nor (angle) turned a non-finite angle, which matplotlib's renderer draws nowhere)
        o = self.options
        shown = o.get("ytick_labels") is not False
        return shown and (not angle or _tick_angle(o.get("ytick_rotation")) is not None)

    def _ylabel_lost(self, yt, lo, hi, log):
        # Whether the y label is drawn nowhere and takes no room: matplotlib places it from its tick labels' boxes, nan
        # when a shown one (major or minor, in the view) is turned a non-finite angle, and leaves it out
        o = self.options
        if not o.get("ylabel"):
            return False
        if any(s for _, s in yt) and self._ylabels_shown(False) and _tick_angle(o.get("ytick_rotation")) is None:
            return True
        if o.get("yminor") and o.get("yminor_labels") is not False and _tick_angle(o.get("yminor_rotation")) is None:
            majors = getattr(self, "_majors", {}).get("y") or [v for v, _ in yt]
            return any(lab and min(lo, hi) <= v <= max(lo, hi) for v, lab in self._minor_labels("y", majors, lo, hi, log))
        return False

    def _yroom(self, yt, lo, hi, log):
        # The room a y axis's tick labels take beside it, their pad included, as (labels, upright): labels, the drawn
        # ones' (major, and minor ones turned, each turned its own angle; 4 for none), upright, the major ones' as if
        # upright (left hidden ones take that, as before rotation counted)
        o = self.options
        ts = self._font("y", "tick")
        # (each label's room: its distance from the plot area, its width and 4 units)
        gap, near = self._ytick_gap() + 4, self._ytick_gap("minor") + 4
        up = max([len(_strip_tags(s)) for _, s in yt] + [1]) * ts * 0.61 + gap if yt else 4
        rot = _tick_angle(o.get("ytick_rotation"))
        rooms = [4]
        if yt and self._ylabels_shown():
            rooms += [up] if not rot else [self._turned_room(s, ts, rot) + gap for _, s in yt]
        mrot = _tick_angle(o.get("yminor_rotation"))
        if o.get("yminor") and o.get("yminor_labels") is not False and (mrot or (mrot == 0 and o.get("frame_hidden"))):
            # (minor labels set (set_yticks(minor=True)) and turned, those in the view: their turned room; upright ones
            # none, as before rotation counted, but on a frameless pie's Axes (frame_hidden), with no other room, their
            # upright room, so that they stay on the canvas)
            majors = getattr(self, "_majors", {}).get("y") or [v for v, _ in yt]
            rooms += [(self._turned_room(lab, ts, mrot) if mrot else len(_strip_tags(lab)) * ts * 0.61) + near
                      for v, lab in self._minor_labels("y", majors, lo, hi, log) if lab and min(lo, hi) <= v <= max(lo, hi)]
        if self._tick_reach("y") is not None:
            # (the ticks' own room; of hidden labels only that)
            out = self._marks_reach("y", bool(yt))
            return max(rooms + [out]), max(up if self._ylabels_shown() else 4, out)
        return max(rooms), up

    def _ytick_turned(self, s, ts, rot, x, y, right, bold=None):
        return _ytick_turned(s, rot, x, y, right, self._text_extent(s, ts, bold))

    def _turned_room(self, s, ts, rot):
        # (a label's box turned rot degrees, as matplotlib measures a turned Text: its width)
        w, _, h = self._text_extent(s, ts)
        t = math.radians(rot)
        return w * abs(math.cos(t)) + h * abs(math.sin(t))

    def _text_extent(self, s, ts, bold=None):
        # (width, ascent, height) of a tick label s (SVG) at size ts: as matplotlib's Agg renderer measures DejaVu Sans
        # (the text_measure option, pyplot's), else estimated, 0.6 of the size a character and matplotlib's least ascent
        # and height for a line, 0.76 and 1 of the size
        m = self.options.get("text_measure")
        t = _strip_tags(s)
        if m is not None:
            import html
            # (bold: the tick labels' own weight unless given)
            bold = self.options.get("ytick_weight") == "bold" if bold is None else bold
            return m(html.unescape(t), ts, bold) if bold else m(html.unescape(t), ts)
        return 0.6 * ts * len(t), 0.76 * ts, ts

    def _left_room(self, yt, lo, hi, log):
        # (the left margin's room for the y tick labels: theirs on a left axis (hidden ones as if upright, as before);
        # on a right one (a colorbar's) as upright ones, as before; turned ones there place the bar themselves, _sides)
        room, up = self._yroom(yt, lo, hi, log)
        if self.options.get("yaxis_side") == "right":
            return up
        return room if self._ylabels_shown() else max(room, up)

    def _sides(self, x, w, h, top, bottom, guess, yt, left, right):
        # (left, right): the margins as the tick labels give them. Turned y tick labels (this panel's or a twin's) may
        # take more room than upright ones would; when that extra room leaves the plot under its 20 units, svg's floor,
        # the extra room is cut, each side's alike in proportion, so the plot keeps its 20 units; no side ever gets less
        # than its upright labels' room, as before rotation counted (if that room alone leaves the plot under 20 units,
        # nothing is cut: the plot keeps its 20 units beyond it, as before, and a wide label overflows, as matplotlib's
        # box stays and its labels do; but a turned label's extra room never pushes a label drawn whole on the canvas
        # there off it). A colorbar's turned labels: its bar moved toward matplotlib's place (left of an upright one's;
        # no label moves matplotlib's), to its box's far side (the right margin before it) but 22 units beyond the box
        # at most (the Axes beside it ends 4 + 4 + its own right margin, 14 at least, before the box); the labels drawn
        # from there
        o = self.options
        if o.get("yaxis_side") == "right" and self._turned_below(yt, guess[2], guess[3], guess[5]):
            return min(left, max(w - right - 20, -22.0)), right
        el = max(0.0, self._left_room(yt, guess[2], guess[3], guess[5]) - self._yroom(yt, guess[2], guess[3], guess[5])[1])
        er = max(0.0, right - self._twin_right(w, h, top, bottom, True))
        over = left + right + 20 - w
        if 0 < over <= el + er:
            left, right = left - el * over / (el + er), right - er * over / (el + er)
        elif over > el + er and el:
            # (the upright room alone floors the plot, which stays 20 units wide from its left margin: the left extra
            # pushes it right only by the room the right labels drawn whole on the canvas in master's place leave
            # there (each ends 4 units inside its room, an upright tick label where its measured width ends), so none
            # of them moves off it; if any overflows there, only as far as brings the turned labels, which end 4 units
            # inside their room, onto the canvas (4 units in at most; nothing beside the canvas's left edge), and by
            # half the room the right labels, 6 units out, have on the canvas there at most: the plot stays on the
            # canvas and the overflowing ones keep half of what they show there. A right extra moves nothing)
            room = (getattr(self, "_fig", None) or (math.inf,))[0] - (x + left - el + 20)
            whole = max(self._twin_right(w, h, top, bottom, reach=True, within=room), right - 4 if right - 4 <= room else 0)
            move = room - whole
            if right - 4 > room or self._twin_right(w, h, top, bottom, reach=True) > room:
                move = min(move, max(el - x, 0.0), (room - 6) / 2)
            left -= el - min(el, max(move, 0.0))
        return left, right

    def _upright_reach(self, yt, lo, hi, log, within=math.inf):
        # (how far beyond its axis a y axis's upright tick labels (major, and minor ones in the view) end, as drawn: 6
        # units out, their widths as _text_extent measures them; those ending within that far only; 0 for none)
        o = self.options
        ts = self._font("y", "tick")
        labs = [s for _, s in yt] if self._ylabels_shown() and not _tick_angle(o.get("ytick_rotation")) else []
        if o.get("yminor") and o.get("yminor_labels") is not False and _tick_angle(o.get("yminor_rotation")) == 0:
            majors = getattr(self, "_majors", {}).get("y") or [v for v, _ in yt]
            labs += [lab for v, lab in self._minor_labels("y", majors, lo, hi, log) if min(lo, hi) <= v <= max(lo, hi)]
        gap = self._ytick_gap()
        return max([r for r in (gap + self._text_extent(s, ts)[0] for s in labs if s) if r <= within] + [0])

    def _right_room(self, yt, lo=None, hi=None, log=False):
        # (a y axis on the right: its tick labels' room, 4 if a twin's are hidden (labelright=False))
        o = self.options
        if lo is None:
            P = getattr(self, "_plot_box", None)
            lo, hi, log = (P.ylo, P.yhi, P.ylog) if P is not None else (0.0, 0.0, False)
        return self._yroom(yt, lo, hi, log)[0]

    def _ylabel_start(self, P, yt):
        # (how far from its bar a vertical colorbar's label starts, or pyplot's y label from the plot area, as matplotlib
        # places it: 4 points beyond the widest tick label drawn, major (7 points out: a tick's 3.5 and its pad's 3.5) or
        # minor (5.4), or the ticks where none is, measured, turned or not)
        o, pt, ts = self.options, 100 / 72, self._font("y", "tick")
        (reach, far), (_, near) = (self._tick_reach("y", k) or d for k, d in (("major", (3.5, 7.0)), ("minor", (2.0, 5.4))))
        end = self._marks_reach("y", bool(yt)) if self._tick_reach("y") else reach * pt if yt else 0.0
        sets = [(yt, "ytick", far)] if self._ylabels_shown() else []
        if o.get("yminor") and o.get("yminor_labels") is not False:
            majors = getattr(self, "_majors", {}).get("y") or [v for v, _ in yt]
            sets.append((self._minor_labels("y", majors, P.ylo, P.yhi, P.ylog), "yminor", near))
        lo, hi = sorted((P.ylo, P.yhi))
        slack = 1e-9 * (hi - lo)
        for labs, kind, out in sets:
            t = _tick_angle(o.get(kind + "_rotation"))
            if t is None:
                continue
            c, n = abs(math.cos(math.radians(t))), abs(math.sin(math.radians(t)))
            for v, s in labs:
                if s and lo - slack <= v <= hi + slack:
                    bold = o.get(kind + "_weight") == "bold"
                    w, h = self._drawn_width(s, ts, bold), self._text_extent(s, ts, bold)[2]
                    end = max(end, out * pt + w * c + h * n)
        return end + 4 * pt

    def _drawn_width(self, s, ts, bold):
        # (the width of a tick label s (SVG) as drawn: math's sub- and superscripts at their own size, the zero-width
        # spaces that end them taking none)
        if "<" not in s:
            return self._text_extent(s, ts, bold)[0]
        import re
        w, sizes = 0.0, [1.0]
        for run in re.split(r"(<[^>]*>)", s.replace("\u200b", "")):
            if run.startswith("</"):
                sizes = sizes[:-1] or [1.0]
            elif run.startswith("<"):
                k = re.search(r'font-size="([\d.]+)%"', run)
                sizes.append(sizes[-1] * (float(k.group(1)) / 100 if k else 1.0))
            elif run:
                w += self._text_extent(run, ts * sizes[-1], bold)[0]
        return w

    def _grid_svg(self, P, xt, yt, lines, cid):
        """grid lines as matplotlib's grid(axis=, which=, ...) asks for them: lines[a, kind] a style for the lines at
        the kind's ("major" or "minor") ticks of the axis a ("at", if any, gives the places), its color, alpha and
        width the panel's unless given; clipped to the plot area (cid), dashed from the axis on"""
        o, out = self.options, []
        for a, ticks, log in (("x", xt, P.xlog), ("y", yt, P.ylog)):
            lo, hi = sorted((P.xlo, P.xhi) if a == "x" else (P.ylo, P.yhi))
            for kind in ("major", "minor"):
                st = lines.get((a, kind))
                if st is None:
                    continue
                d, at = [], [v for v, _ in ticks]
                if kind == "minor":
                    at = st["at"](lo, hi, at) if st.get("at") else [v for v, _ in self._minor_labels(a, at, lo, hi, log)]
                    at = [v for v in at if lo <= v <= hi]
                elif st.get("at"):
                    at = st["at"](lo, hi, at)
                for v in at:
                    p = P.map(v, P.ylo, clamp=False) if a == "x" else P.map(P.xlo, v, clamp=False)
                    if p:
                        d.append("M%s %sV%s" % (_fmt(p[0]), _fmt(P.top + P.h), _fmt(P.top)) if a == "x" else
                                 "M%s %sH%s" % (_fmt(P.left), _fmt(p[1]), _fmt(P.left + P.w)))
                if not d:
                    continue
                color = st.get("color") or o.get("grid_color")
                alpha = st["alpha"] if "alpha" in st else o.get("grid_alpha")
                if alpha is None and not color:
                    alpha = 0.15
                out.append('<path d="%s" fill="none" stroke="%s"%s stroke-width="%s"%s%s%s/>' % (
                    "".join(d), _esc(color or "currentColor"), ' stroke-opacity="%s"' % _fmt(alpha) if alpha is not None else "",
                    _fmt(st["width"] if "width" in st else o.get("grid_width", 1)),
                    ' stroke-dasharray="%s"' % _esc(st["dash"]) if st.get("dash") else "",
                    ' stroke-dashoffset="%s"' % _fmt(st["offset"]) if st.get("dash") and st["offset"] else "",
                    ' clip-path="url(#%s)"' % cid if st.get("clip", True) else ""))
        return "".join(out)

    def _minor_labels(self, a, majors, lo, hi, log):
        # The minor ticks set on axis a with their labels as drawn (SVG), [(value, label)]: none where a major tick is
        # (majors, those beyond the view too), within 1e-5 of the view (lo, hi) on the scale
        o = self.options
        ts = self._font(a, "tick")
        mrk = o.get("markup")
        bold = o.get(a + "minor_weight") == "bold"
        mrich = (lambda t: mrk.svg(t, ts)) if mrk else (lambda t: _rich(t, bold))
        tr = (lambda v: math.log10(v) if v > 0 else -math.inf) if log else (lambda v: v)
        tol = abs(tr(hi) - tr(lo)) * 1e-5
        kept = [(v, lab) for v, lab in o.get(a + "minor") or () if not (log and v <= 0) and not any(abs(tr(v) - tr(m)) <= tol for m in majors)]
        seq = o.get(a + "minor_seq")
        if seq is not None:  # (labels by position among the minor ticks left)
            kept = [(v, seq[i] if i < len(seq) else "") for i, (v, _) in enumerate(kept)]
        # (each label as drawn: the default formatter's none on a linear axis, the LogFormatter's on a log one)
        dflt = _mpl_log_format([v for v, _ in kept], lo, hi) if log else [""] * len(kept)
        return [(v, (_mathdefault_svg(d) if d else "") if lab is None else (mrich(lab) if lab else ""))
                for (v, lab), d in zip(kept, dflt)]

    def _turned_below(self, yt, lo, hi, log):
        # [(f, below)]: each drawn turned y tick label's reach below its tick (px), f the tick's place up the axis (0 to
        # 1); matplotlib's default rotation_mode puts the turned box's top half its ascent above the tick, so its reach
        # is the rest of its height. Upright ones none (the bottom margin holds them).
        o = self.options
        ts = self._font("y", "tick")
        if lo == hi or (log and not (lo > 0 and hi > 0)):
            return []
        tr = (lambda v: math.log10(v) if v > 0 else None) if log else (lambda v: v)
        out = []
        sets = [(yt, _tick_angle(o.get("ytick_rotation")) if self._ylabels_shown() else None)]
        if o.get("yminor") and o.get("yminor_labels") is not False:
            majors = getattr(self, "_majors", {}).get("y") or [v for v, _ in yt]
            sets.append((self._minor_labels("y", majors, lo, hi, log), _tick_angle(o.get("yminor_rotation"))))
        for labs, rot in sets:
            if not rot:
                continue
            t = math.radians(rot)
            for v, s in labs:
                if not s or not min(lo, hi) <= v <= max(lo, hi) or tr(v) is None:
                    continue
                w, a, h = self._text_extent(s, ts)
                out.append(((tr(v) - tr(lo)) / (tr(hi) - tr(lo)), w * abs(math.sin(t)) + h * abs(math.cos(t)) - a / 2))
        return out

    def _turned_bottom(self, w, h, top, bottom, guess, yt):
        # (the bottom margin, more if a turned y tick label (this panel's, or a twin's) would reach below the box:
        # matplotlib's default margins hold one such as set_yticks([0], ['123456'], rotation=270); never more than
        # leaves the plot its 20 units, svg's floor)
        o = self.options
        if o.get("exact") or not self._axes_room("y", guess):
            return bottom
        for f, below in self._reach(w, h, top, bottom, guess, yt):
            if f < 1:
                bottom = max(bottom, min((below + 2 - f * (h - top)) / (1 - f), h - top - 20))
        return bottom

    def _reach(self, w, h, top, bottom, guess, yt):
        # (_turned_below's of this panel's turned y tick labels and its twins')
        reach = self._turned_below(yt, guess[2], guess[3], guess[5])
        for tw in self.options.get("twin_room") or ():
            if tw.options.get("axes", True) is False:
                continue
            g = tw.ranges(max(w - 70, 50), max(h - top - bottom, 50))
            tyt = tw.ticks(g[2], g[3], g[5], tw.options.get("yticks"), tw.options.get("yticklabels"), max(3, int(h / 70)), "y")
            reach += tw._turned_below(tyt, g[2], g[3], g[5])
        return reach

    def _twin_right(self, w, h, top, bottom, upright=False, reach=False, within=math.inf):
        # (the right margin: 14, or the room its twins' y axes (matplotlib's twinx, drawn in this panel's plot area)
        # take there, their tick labels and labels with their pads; upright, their tick labels' room as if upright,
        # as before rotation counted; reach, how far beyond the plot their upright tick labels end (within that far
        # only), _upright_reach)
        right = 0 if reach else 14
        for tw in self.options.get("twin_room") or ():
            t = tw.options
            if t.get("axes", True) is False:
                continue
            g = tw.ranges(max(w - 70, 50), max(h - top - bottom, 50))
            yt = tw.ticks(g[2], g[3], g[5], t.get("yticks"), t.get("yticklabels"), max(3, int(h / 70)), "y")
            if reach:
                right = max(right, tw._upright_reach(yt, g[2], g[3], g[5], within))
                continue
            r = (tw._yroom(yt, g[2], g[3], g[5])[1] if tw._ylabels_shown(False) else 4) if upright else tw._right_room(yt, g[2], g[3], g[5])
            right = max(right, r + (tw._font("y", "label") + 6 + float(t.get("ylabel_pad", 0))
                                    if t.get("ylabel") and not tw._ylabel_lost(yt, g[2], g[3], g[5]) else 0))
        return right

    def svg(self, x, y, w, h):
        """SVG for this panel inside the box (x, y, w, h); returns (svg, description)."""
        o = self.options
        frame = o.get("frame", False)
        show_axes = o.get("axes", True)
        title, xlabel, ylabel = o.get("title"), o.get("xlabel"), o.get("ylabel")
        mk = o.get("markup")
        rich = (lambda t, size: mk.svg(t, size)) if mk else (lambda t, size: _rich(t))
        # font sizes (pixels): tick labels, axis labels, title
        ts, tts = self._font("x", "tick"), float(o.get("title_size", 14))
        ls, yls = self._font("x", "label"), self._font("y", "label")
        right_y = o.get("yaxis_side") == "right"
        # margins around the plot area, for tick labels, axis labels and title; a y offset text's room as large as
        # any panel's of the same row (render_frame's _min_top), so the row's plot areas stay aligned
        top, bottom, guess, yt, room = self._margins(x, y, w, h)
        top = max(top, room, getattr(self, "_min_top", 0))
        sub = o.get("subtitle") if title else None
        sub_h = tts + 4 if sub else 0  # (the subtitle's line, under the title)
        right = self._twin_right(w, h, top, bottom)
        lw = self._left_room(yt, guess[2], guess[3], guess[5])
        if ylabel and self._ylabel_lost(yt, guess[2], guess[3], guess[5]):
            ylabel = None
        left = (lw + (yls + 6 + self._label_far("y") if ylabel else 0)) if self._axes_room("y", guess) else 8
        if self._axes_room(None, guess):
            left, right = self._sides(x, w, h, top, bottom, guess, yt, left, right)
        if o.get("exact"):
            # (matplotlib's axes: the box is the plot area; labels and the
            # title go outside it)
            left = top = right = bottom = 0
            top = sub_h  # (except a subtitle's line: the title stays where it was)
        # (a grid's panels: at least the margins of the others in its column
        # (left, right) and row (top, bottom), so that their plot areas line up)
        least = o.get("margins_at_least")
        if least and not o.get("exact"):
            left, top, right, bottom = (max(m, n) for m, n in zip((left, top, right, bottom), least))
        bottom = self._turned_bottom(w, h, top, bottom, guess, yt)
        # (an exactly placed panel keeps its size, however narrow, as matplotlib's; others keep 20 units to draw in)
        floor = 1e-9 if o.get("exact") else 20
        pw, ph = max(floor, w - left - right), max(floor, h - top - bottom)
        ar = o.get("aspect_ratio")
        # (anchor: where the plot area shrunk to a shape is in its room, from the bottom left; the middle by default)
        cx, cy = o.get("anchor") or (0.5, 0.5)
        if o.get("fit_aspect") and ar not in (None, "automatic", "auto"):
            # keep the ranges (given or autoscaled) and shrink the plot area
            # to their shape instead
            # (a log axis in decades, as matplotlib's apply_aspect measures it)
            bx = self.ranges(pw, ph)
            span = lambda lo, hi, log: abs(math.log10(hi) - math.log10(lo)) if log and lo > 0 and hi > 0 else 0.0 if log else abs(hi - lo)
            xr, yr = span(bx[0], bx[1], bx[4]), span(bx[2], bx[3], bx[5]) * float(ar)
            if xr > 0 and yr > 0:
                k = min(pw / xr, ph / yr)
                left += (pw - xr * k) * cx
                top += (ph - yr * k) * (1 - cy)
                pw, ph = xr * k, yr * k
        elif o.get("box_aspect") is not None:
            # (matplotlib's set_box_aspect: the plot area as high as this times its width, whatever the ranges)
            k = min(pw, ph / o["box_aspect"])
            left += (pw - k) * cx
            top += (ph - k * o["box_aspect"]) * (1 - cy)
            pw, ph = k, k * o["box_aspect"]
        H = getattr(getattr(self, "_host_panel", None), "_plot_box", None) if o.get("twin_host") else None
        if H is not None:
            # (a twin (matplotlib's twinx): its host's plot area and x axis, the host drawn already; its own y axis)
            pw, ph = H.w, H.h
            xlo, xhi, xlog = H.xlo, H.xhi, H.xlog
            _, _, ylo, yhi, _, ylog = self.ranges(pw, ph)
            P = _Placed(H.left, H.top, pw, ph, xlo, xhi, ylo, yhi, xlog, ylog)
        else:
            xlo, xhi, ylo, yhi, xlog, ylog = self.ranges(pw, ph)
            P = _Placed(x + left, y + top, pw, ph, xlo, xhi, ylo, yhi, xlog, ylog)
        for a in "xy":
            if o.get("%swarp" % a):
                P.warp(a, o["%swarp" % a])
        self._plot_box = P
        P.markup = o.get("markup")
        P.prims = self._data_prims()  # (the panel's data, for a quiver's eps as matplotlib's dataLim gives it)
        P.mirror = getattr(self, "_mirror", (False, False))
        P.fig = getattr(self, "_fig", None) or (x + w, y + h)  # (the figure's size, for figure coordinates)
        # Sage's axes carry more ticks than matplotlib's frame
        dx, dy = (85, 55) if frame else (60, 45)
        xt = self.ticks(xlo, xhi, xlog, o.get("xticks"), o.get("xticklabels"), max(3, int(pw / dx)))
        yt = self.ticks(ylo, yhi, ylog, o.get("yticks"), o.get("yticklabels"), max(3, int(ph / dy)), "y")
        if H is not None:
            # (the shared x axis, its ticks, grid lines and offset text, is drawn by the host)
            xt = []
            getattr(self, "_offset_text", {}).pop("x", None)

        out = ['<g class="sb-panel" data-xr="%r %r" data-yr="%r %r" data-box="%s %s %s %s"%s%s>' % (
            xlo, xhi, ylo, yhi, _fmt(P.left), _fmt(P.top), _fmt(pw), _fmt(ph),
            ' data-xlog="1"' if xlog else "", ' data-ylog="1"' if ylog else "")]
        if o.get("overlay"):
            # (a figure's legend over its plots (Figure.legend): no data range of its own for a pointer readout)
            out = ['<g class="sb-overlay">']
        cid = "sbclip%d" % _next_id()
        # (matplotlib clips to the Axes box itself, clip_exact: a line just
        # past a limit drew in the margin, W51; Sage's figures keep a little
        # room for markers and lines at the edges)
        pad = 0 if o.get("clip_exact") else 4
        out.append('<clipPath id="%s"><rect x="%s" y="%s" width="%s" height="%s"/></clipPath>' % (
            cid, _fmt(P.left - pad), _fmt(P.top - pad), _fmt(pw + 2 * pad), _fmt(ph + 2 * pad)))
        if o.get("facecolor") not in (None, "none"):
            out.append('<rect x="%s" y="%s" width="%s" height="%s" fill="%s" stroke="none"/>' % (
                _fmt(P.left), _fmt(P.top), _fmt(pw), _fmt(ph), _esc(o["facecolor"])))
        # (what draws under the rest, unclipped: matplotlib's tables, zorder 0)
        # (grid_z: the grid among the primitives by its zorder, matplotlib's axisbelow='line')
        grid_z = o.get("grid_z") if o.get("grid") else None
        # (ticks pointing into the plot area: above images and filled regions, below lines, as matplotlib's axis, zorder
        # 1.5)
        over = any(g[2] != "out" for g in (o.get("tick_geo") or {}).values()) and any(_z_of(p) < 1.5 for p in self.primitives)
        self._marks_over = [] if over and show_axes else None
        z_mode = _z_order(self.primitives) is not self.primitives or grid_z is not None or over \
            or any(p.options.get("free") for p in self.primitives)  # (one unclipped keeps its place in the order)
        if z_mode and grid_z is None and o.get("grid"):
            # (a zorder given: the grid at its own level, pyplot's 0.5 under everything or 2.5 over the lines)
            grid_z = o.get("grid_level")
        if not z_mode:
            out += [p.svg(P.of(p)) for p in self.primitives if p.options.get("under")]
        grid = ""
        gl = o.get("gridlines")
        if o.get("grid") and gl is not None and not gl.get("plain"):
            grid = self._grid_svg(P, xt, yt, gl, cid)
            if not o.get("grid_above") and grid_z is None:
                out.append(grid)
        elif o.get("grid"):
            g, gx, gy = [], [v for v, _ in xt], [v for v, _ in yt]
            if gl is not None:  # (a plain grid of a log axis: where its lines are, a function of its view)
                gx, gy = (f(min(u, w), max(u, w), v) if f else v for f, u, w, v in (
                    (gl["x", "major"]["at"], xlo, xhi, gx), (gl["y", "major"]["at"], ylo, yhi, gy)))
            for v in gx:
                p = P.map(v, ylo, clamp=False)
                if p:
                    g.append("M%s %sV%s" % (_fmt(p[0]), _fmt(P.top), _fmt(P.top + ph)))
            for v in gy:
                p = P.map(xlo, v, clamp=False)
                if p:
                    g.append("M%s %sH%s" % (_fmt(P.left), _fmt(p[1]), _fmt(P.left + pw)))
            if any(o.get(k) is not None for k in ("grid_color", "grid_dash", "grid_width", "grid_alpha")):
                grid = '<path d="%s" fill="none" stroke="%s"%s stroke-width="%s"%s/>' % (
                    "".join(g), _esc(o.get("grid_color") or "currentColor"),
                    ' stroke-opacity="%s"' % _fmt(o["grid_alpha"]) if o.get("grid_alpha") is not None else
                    ("" if o.get("grid_color") else ' stroke-opacity="0.15"'),
                    _fmt(o.get("grid_width", 1)), ' stroke-dasharray="%s"' % _esc(o["grid_dash"]) if o.get("grid_dash") else "")
            else:
                grid = '<path d="%s" stroke="currentColor" stroke-opacity="0.15" stroke-width="1"/>' % "".join(g)
            if not o.get("grid_above") and grid_z is None:
                out.append(grid)
        if show_axes:
            out.append(self._axes_svg(P, xt, yt, frame))
        def body(p):
            b = p.svg(P.of(p))
            if p.options.get("no_layout") and b:
                # (in_layout=False: drawn, but marked so a tight bounding box leaves it out, as matplotlib's)
                b = '<g data-nolayout="1">' + b + '<!--/nolayout--></g>'
            return b

        order = _z_order(self.primitives, z_mode)
        if not z_mode:
            out.append('<g clip-path="url(#%s)">' % cid)
            free = []  # (what is drawn unclipped: matplotlib's text, unless clip_on=True)
            for p in order:
                if not p.options.get("under"):
                    (free if p.options.get("clip") is False else out).append(body(p))
            out.append("</g>")
            out += free
        else:
            # (by zorder: the clipped and the unclipped in that one order, each run of clipped ones in a clipped group;
            # an annotation's zorder among them, text's default 3, as matplotlib's)
            # (what is drawn under the rest (a table) taking its place by its zorder, unclipped)
            clipped = False
            if grid_z is not None:
                order = sorted(order + [_GridAt(grid, grid_z)], key=_z_of)
            if self._marks_over:
                marks = _GridAt("".join(self._marks_over), 1.5)
                marks.options["clip"] = False
                order = sorted(order + [marks], key=_z_of)
            for p in order:
                c = p.options.get("clip") is not False and not p.options.get("under")
                if c != clipped:
                    out.append('<g clip-path="url(#%s)">' % cid if c else "</g>")
                    clipped = c
                out.append(body(p))
            if clipped:
                out.append("</g>")
        if grid and o.get("grid_above") and grid_z is None:
            out.append(grid)
        if show_axes and frame and any(isinstance(p, Patches) for p in self.primitives):
            # filled regions reach the frame: draw it again on top
            out.append('<rect x="%s" y="%s" width="%s" height="%s" fill="none" stroke="%s" stroke-width="%s"/>' % (
                _fmt(P.left), _fmt(P.top), _fmt(pw), _fmt(ph), _esc(o.get("edgecolor") or "currentColor"), _fmt(o.get("frame_width", 0.8))))
        own = o.get("own_texts") or {}
        if show_axes and (xlabel or ylabel):
            if xlabel:
                has_xt = bool(xt)
                bx = o.get("xlabel_weight") == "bold"
                turned = self._turned_extra(xt, P.xlo, P.xhi, P.xlog)
                by = (P.top - self._label_room(ts * 1.75, has_xt) - turned - ls * 0.3 - float(o.get("xlabel_pad", 0))
                      if o.get("xaxis_side") == "top" else
                      P.top + ph + self._label_room(ts * 1.75, has_xt) + turned + ls * 1.0 + float(o.get("xlabel_pad", 0)))
                # (own_texts: pyplot's titles and labels with a place, color, turn or box of their own)
                out.append(own["x"].svg(P, 0, by, o) if own.get("x") else
                           '<text x="%s" y="%s" text-anchor="middle" font-size="%s"%s%s>%s</text>' % (
                    _fmt(P.left + pw / 2), _fmt(by), _fmt(ls), _BOLD if bx else "", _fill(o.get("label_color")), _rich(xlabel, True) if bx else rich(xlabel, ls)))
            if ylabel:
                lwr = self._left_room(yt, P.ylo, P.yhi, P.ylog)
                pad = float(o.get("ylabel_pad", 0))
                if right_y:
                    cx = P.left + pw + (self._ylabel_start(P, yt) + yls / 2 if o.get("colorbar") or self._tick_reach("y") else
                                        self._right_room(yt) + yls * 0.55) + pad
                    rot = 90 if o.get("ylabel_rotation") == 90 else -90
                else:
                    cx, rot = P.left - (self._ylabel_start(P, yt) + yls / 2 if self._tick_reach("y") else lwr + yls * 0.55) - pad, -90
                cy, by = P.top + ph / 2, o.get("ylabel_weight") == "bold"
                out.append(own["y"].svg(P, cx, cy, o) if own.get("y") else '<text x="%s" y="%s" text-anchor="middle" dominant-baseline="middle" font-size="%s" transform="rotate(%s %s %s)"%s%s>%s</text>' % (
                    _fmt(cx), _fmt(cy), _fmt(yls), rot, _fmt(cx), _fmt(cy), _BOLD if by else "", _fill(o.get("label_color")),
                    _rich(ylabel, True) if by else rich(ylabel, yls)))
        if title:
            ty = P.top - max(8, tts * 0.6 + 4)
            # (above x tick labels drawn above the plot, major and minor, as matplotlib's title clears them)
            minor = []
            if o.get("xminor_labels_top") and o.get("xminor"):
                majors = getattr(self, "_majors", {}).get("x") or [v for v, _ in xt]
                minor = self._minor_labels("x", majors, P.xlo, P.xhi, P.xlog)
            room = self._top_labels_room(xt, minor)
            if room:
                ty -= room - 0.3 * ts
            out.append("".join(t.svg(P, 0, ty, o) for t in own["title"]) if own.get("title") else
                       '<text x="%s" y="%s" text-anchor="middle" font-size="%s"%s%s>%s</text>' % (
                _fmt(P.left + pw / 2), _fmt(ty - sub_h), _fmt(tts),
                ' font-weight="%s"' % _esc(o.get("title_weight", "600")) if o.get("title_weight", "600") != "normal" else "",
                _fill(o.get("title_color")),
                _rich(title, True) if o.get("title_weight") == "bold" and not o.get("markup") else rich(title, tts)))
            if sub:
                out.append('<text x="%s" y="%s" text-anchor="middle" font-size="%s"%s>%s</text>' % (
                    _fmt(P.left + pw / 2), _fmt(ty), _fmt(tts), ' font-weight="bold"' if sub[1] == "bold" else "", rich(sub[0], tts)))
        out.append(self._legend_svg(P))
        out.append("</g>")
        return "".join(out), self.describe(xlo, xhi, ylo, yhi, xlog, ylog)

    def _axes_svg(self, P, xt, yt, frame):
        out = []
        tick = []
        ts, ys = self._font("x", "tick"), self._font("y", "tick")
        right_y = self.options.get("yaxis_side") == "right"
        o = self.options
        if frame:
            # (frame_hidden: matplotlib's frame off, its ticks still drawn, as a pie's set afterwards)
            if not o.get("frame_hidden") and not o.get("frame_off"):
                out.append('<rect x="%s" y="%s" width="%s" height="%s" fill="none" stroke="%s" stroke-width="%s"/>' % (
                    _fmt(P.left), _fmt(P.top), _fmt(P.w), _fmt(P.h), _esc(o.get("edgecolor") or "currentColor"), _fmt(o.get("frame_width", 0.8))))
            ax_y, ax_x = P.top + P.h, P.left
            skip_x = skip_y = None
        else:
            # Sage: axes cross at the origin when it is in view, else along an edge
            yv = 0.0 if P.ylo <= 0 <= P.yhi and not P.ylog else (P.ylo if P.ylo > 0 or P.ylog else P.yhi)
            xv = 0.0 if P.xlo <= 0 <= P.xhi and not P.xlog else (P.xlo if P.xlo > 0 or P.xlog else P.xhi)
            ax_y = P.map(P.xlo, yv, clamp=False)[1]
            ax_x = P.map(xv, P.ylo, clamp=False)[0]
            out.append('<path d="M%s %sH%sM%s %sV%s" stroke="currentColor" stroke-width="0.8"/>' % (
                _fmt(P.left), _fmt(ax_y), _fmt(P.left + P.w), _fmt(ax_x), _fmt(P.top), _fmt(P.top + P.h)))
            skip_x = xv if (P.ylo < 0 < P.yhi and xv == 0.0) else None
            skip_y = yv if (P.xlo < 0 < P.xhi and yv == 0.0) else None
        labels, ylabels, ytick = [], [], []
        # (the tick labels' weights: the major ones' their group's; a minor one or an offset text of another weight has
        # its own)
        xw, yw = (o.get(a + "tick_weight") == "bold" for a in "xy")
        # (tick_colors: the marks' and the labels' colors where given (matplotlib's tick_params), else the axis's; the
        # major labels' their group's, another's its own)
        tc = o.get("tick_colors") or {}
        apart = tc or o.get("tick_geo") or o.get("xtick_label_color") or o.get("ytick_label_color")
        color = lambda a, *part: tc.get((a,) + part) or (
            None if part[-1] == "mark" else o.get(a + "tick_label_color")) or o.get(a + "tick_color")

        def weighted(a, key, *part):
            bold, c = o.get(key) == "bold", color(a, *part)
            return ("" if bold == (xw if a == "x" else yw) else _BOLD if bold else ' font-weight="normal"') + \
                ("" if c == color(a, "major", "label") else _fill(c or "currentColor"))
        geo = o.get("tick_geo") or {}

        def mark(a, kind, sign, usual):
            # (a tick's mark from the axis's edge, outwards sign's way along the page: usual px long, or tick_geo's)
            g, go = geo.get((a, kind)), "v" if a == "x" else "h"
            if g is None or g[0::2][:2] == ((3.5, "out") if kind == "major" else (2.0, "out")):
                return go + _fmt(sign * usual)
            n = sign * g[0] * 100 / 72
            if g[2] == "inout":
                return ("m0 %s" if a == "x" else "m%s 0") % _fmt(-n / 2) + go + _fmt(n)
            return go + _fmt(-n if g[2] == "in" else n)
        xfar, xnear, ygap, ynear = self._tick_shift("x"), self._tick_shift("x", "minor"), self._ytick_gap(), self._ytick_gap("minor")
        # (how far above the plot area the baseline of a top axis's tick labels is)
        xtop = xfar + ts * 0.6 if self._tick_reach("x") is None else self._top_gap(ts) + 0.24 * ts
        xrot = float(o.get("xtick_rotation") or 0) % 360
        # (turned y labels: _ytick_turned, matplotlib's rotation= and labelrotation; upright ones as before; none at a
        # non-finite angle)
        yrot = _tick_angle(o.get("ytick_rotation"))
        yshown = self._ylabels_shown()
        top_x = o.get("xaxis_side") == "top"
        for v, s in xt:
            p = P.map(v, P.ylo, clamp=False)
            if p is None:
                continue
            if top_x:
                # (the x axis above the panel, as a colorbar above its Axes has it: the ticks up, their labels above)
                tick.append("M%s %s%s" % (_fmt(p[0]), _fmt(P.top), mark("x", "major", -1, 4)))
                if (o.get("xtick_label2") if o.get("xtick_label2") is not None else o.get("xtick_labels") is not False) \
                        and math.isfinite(xrot):
                    labels.append(self._top_label_svg(s, p[0], P, ts, xrot) if xrot else
                                  '<text x="%s" y="%s" text-anchor="middle">%s</text>' % (_fmt(p[0]), _fmt(P.top - xtop), s))
                if o.get("xtick_labels") is True and math.isfinite(xrot):
                    # (labelbottom=True on a top axis: matplotlib's label1 below the plot too)
                    labels.append('<text x="%s" y="%s" text-anchor="middle">%s</text>' % (
                        _fmt(p[0]), _fmt(P.top + P.h + self._xtick_base(ts)), s))
                continue
            if o.get("xtick_marks") is not False:  # (matplotlib's bottom=False: no mark)
                tick.append("M%s %s%s" % (_fmt(p[0]), _fmt(ax_y), mark("x", "major", 1, 4 if frame else 3)))
            if o.get("xtick_labels_top") and math.isfinite(xrot):
                # (labeltop: the label above the panel too, as matplotlib's label2)
                labels.append(self._top_label_svg(s, p[0], P, ts, xrot))
            if skip_x is not None and abs(v - skip_x) < 1e-12:
                continue
            # (matplotlib's labelbottom=False: the tick, no label; nor one turned a non-finite angle, drawn nowhere)
            if o.get("xtick_labels") is False or not math.isfinite(xrot):
                continue
            ly = (P.top + P.h if frame else min(max(ax_y, P.top), P.top + P.h)) + self._xtick_base(ts)
            if xrot:
                # (turned as matplotlib's default rotation_mode places it:
                # the turned label's box centred under the tick, its top
                # where an upright label's top is; W41)
                H = self._turned_height(s, ts, xrot, xw)
                cy = ly - ts * 0.8 + H / 2
                labels.append('<text x="%s" y="%s" text-anchor="middle" dominant-baseline="central" transform="rotate(%s %s %s)">%s</text>' % (
                    _fmt(p[0]), _fmt(cy), _fmt(-xrot), _fmt(p[0]), _fmt(cy), s))
                continue
            labels.append('<text x="%s" y="%s" text-anchor="middle">%s</text>' % (_fmt(p[0]), _fmt(ly), s))
        for v, s in yt:
            p = P.map(P.xlo, v, clamp=False)
            if p is None:
                continue
            if right_y:
                if o.get("ytick_marks") is not False:
                    ytick.append("M%s %s%s" % (_fmt(P.left + P.w), _fmt(p[1]), mark("y", "major", 1, 4)))
                if yshown:
                    ylabels.append(self._ytick_turned(s, ys, yrot, P.left + P.w + ygap, p[1], True) if yrot else
                                   '<text x="%s" y="%s" text-anchor="start" dominant-baseline="middle">%s</text>' % (_fmt(P.left + P.w + ygap), _fmt(p[1]), s))
                continue
            if o.get("ytick_marks") is not False:  # (left=False)
                ytick.append("M%s %s%s" % (_fmt(ax_x), _fmt(p[1]), mark("y", "major", -1, 4 if frame else 3)))
            if skip_y is not None and abs(v - skip_y) < 1e-12:
                continue
            if not yshown:  # (labelleft=False)
                continue
            lx = (P.left if frame else min(max(ax_x, P.left), P.left + P.w)) - ygap
            ylabels.append(self._ytick_turned(s, ys, yrot, lx, p[1], False) if yrot else
                           '<text x="%s" y="%s" text-anchor="end" dominant-baseline="middle">%s</text>' % (_fmt(lx), _fmt(p[1]), s))
        # (minor ticks set: shorter marks, 2 points to the major ticks' 3.5, as matplotlib's, with their labels; none
        # where a major tick is, within 1e-5 of the view on the scale)
        majors_all = getattr(self, "_majors", {})
        minors = {"x": tick, "y": ytick}
        if apart:  # (a path of their own: their color may be another)
            minors = {"x": [], "y": []}
        for a, majors in (("x", majors_all.get("x") or [v for v, _ in xt]), ("y", majors_all.get("y") or [v for v, _ in yt])):
            if not o.get(a + "minor"):
                continue
            lo_, hi_ = (P.xlo, P.xhi) if a == "x" else (P.ylo, P.yhi)
            kept = self._minor_labels(a, majors, lo_, hi_, P.xlog if a == "x" else P.ylog)
            mrot = float(o.get(a + "minor_rotation") or 0)
            mangle = _tick_angle(mrot)  # (None: non-finite, the labels drawn nowhere)
            mw, mt = weighted(a, a + "minor_weight", "minor", "label"), minors[a]
            heavy = o.get(a + "minor_weight") == "bold"
            for v, lab in kept:
                p = P.map(v, P.ylo, clamp=False) if a == "x" else P.map(P.xlo, v, clamp=False)
                if p is None or not (min(lo_, hi_) <= v <= max(lo_, hi_)):
                    continue
                if a == "x":
                    if o.get("xminor_marks") is not False:
                        mt.append("M%s %s%s" % (_fmt(p[0]), _fmt(ax_y), mark("x", "minor", 1, 2.3 if frame else 1.7)))
                    if lab and o.get("xminor_labels_top") and mangle is not None:
                        # (labeltop for the minor ticks: their labels above the panel too, as matplotlib's label2)
                        ly = _fmt(P.top - self._top_gap(ts, "minor") - 0.24 * ts)
                        rot = ' transform="rotate(%s %s %s)"' % (_fmt(-mrot), _fmt(p[0]), ly) if mrot else ""
                        labels.append('<text x="%s" y="%s" text-anchor="middle"%s%s>%s</text>' % (
                            _fmt(p[0]), ly, rot, mw, lab))
                    if lab and o.get("xminor_labels") is not False and mangle is not None:
                        ly = (P.top + P.h if frame else min(max(ax_y, P.top), P.top + P.h)) + self._xtick_base(ts, "minor")
                        if mangle:  # (turned as the major ones are)
                            ly += self._turned_height(lab, ts, mangle, heavy) / 2 - ts * 0.8
                        rot = ' dominant-baseline="central" transform="rotate(%s %s %s)"' % (_fmt(-mrot), _fmt(p[0]), _fmt(ly)) if mangle else ""
                        labels.append('<text x="%s" y="%s" text-anchor="middle"%s%s>%s</text>' % (_fmt(p[0]), _fmt(ly), rot, mw, lab))
                elif right_y:
                    if o.get("yminor_marks") is not False:
                        mt.append("M%s %s%s" % (_fmt(P.left + P.w), _fmt(p[1]), mark("y", "minor", 1, 2.3)))
                    if lab and o.get("yminor_labels") is not False and mangle is not None:
                        ylabels.append(self._ytick_turned(lab, ys, mangle, P.left + P.w + ynear, p[1], True, heavy).replace("<text", "<text" + mw, 1) if mangle else
                                       '<text x="%s" y="%s" text-anchor="start" dominant-baseline="middle"%s>%s</text>' % (
                                           _fmt(P.left + P.w + ynear), _fmt(p[1]), mw, lab))
                else:
                    if o.get("yminor_marks") is not False:
                        mt.append("M%s %s%s" % (_fmt(ax_x), _fmt(p[1]), mark("y", "minor", -1, 2.3 if frame else 1.7)))
                    if lab and o.get("yminor_labels") is not False and mangle is not None:
                        lx = (P.left if frame else min(max(ax_x, P.left), P.left + P.w)) - ynear
                        ylabels.append(self._ytick_turned(lab, ys, mangle, lx, p[1], False, heavy).replace("<text", "<text" + mw, 1) if mangle else
                                       '<text x="%s" y="%s" text-anchor="end" dominant-baseline="middle"%s>%s</text>' % (
                                           _fmt(lx), _fmt(p[1]), mw, lab))
        # (matplotlib's offset texts: x at the right end below the tick labels, or above them when the x axis
        # is on top, as a top colorbar's; y above the axis's top)
        offs = getattr(self, "_offset_text", {})
        if offs.get("x") and (o.get("xtick_labels") is not False or o.get("xtick_labels_top")):
            # (shown with the labels above only too: just below the axis then, where no labels are, as matplotlib's)
            oy = (P.top - xtop - ts * 1.3 if o.get("xaxis_side") == "top" else
                  P.top + P.h + ts * (1.06 if o.get("xtick_labels") is False else 2.9) + xfar)
            oy += self._turned_extra(xt, P.xlo, P.xhi, P.xlog) * (-1 if o.get("xaxis_side") == "top" else 1)
            labels.append('<text x="%s" y="%s" text-anchor="end"%s>%s</text>' % (
                _fmt(P.left + P.w), _fmt(oy), weighted("x", "offset_weight", "offset"), offs["x"]))
        # (ticks on the right, as a colorbar's: the y one above the axis's top right, right-aligned there, as
        # matplotlib's offset text position 'right')
        if offs.get("y") and o.get("ytick_labels") is not False:
            ylabels.append('<text x="%s" y="%s" text-anchor="%s"%s>%s</text>' % (
                _fmt(P.left + P.w if right_y else P.left), _fmt(P.top - ys * 0.4), "end" if right_y else "start",
                weighted("y", "offset_weight", "offset"), offs["y"]))
        xc, yc = color("x", "major", "label"), color("y", "major", "label")
        if apart:
            for a, tk in (("x", tick), ("y", ytick)):
                for kind, d in (("major", tk), ("minor", minors[a])):
                    if d:
                        g, usual = geo.get((a, kind)), 0.8 if kind == "major" else 0.6
                        to = out if getattr(self, "_marks_over", None) is None else self._marks_over
                        to.append('<path d="%s" stroke="%s" stroke-width="%s"/>' % (
                            "".join(d), _esc(color(a, kind, "mark") or "currentColor"),
                            "0.8" if g is None or g[1] == usual else _fmt(g[1] * 100 / 72)))
            for c, w, lb, size in ((xc, xw, labels, ts), (yc, yw, ylabels, ys)):
                out.append('<g font-size="%s"%s%s>%s</g>' % (_fmt(size), _BOLD if w else "", _fill(c), "".join(lb)))
        elif xc is None and yc is None and xw == yw and ts == ys:
            # (both the page's text color: one path and one group, as always)
            out.append('<path d="%s" stroke="currentColor" stroke-width="0.8"/>' % "".join(tick + ytick))
            out.append('<g font-size="%s"%s>%s</g>' % (_fmt(ts), _BOLD if xw else "", "".join(labels + ylabels)))
        else:
            for c, w, tk, lb, size in ((xc, xw, tick, labels, ts), (yc, yw, ytick, ylabels, ys)):
                out.append('<path d="%s" stroke="%s" stroke-width="0.8"/>' % ("".join(tk), _esc(c or "currentColor")))
                out.append('<g font-size="%s"%s%s>%s</g>' % (_fmt(size), _BOLD if w else "", _fill(c), "".join(lb)))
        return "".join(out)

    def _best_legend_loc(self, P, place, w, h):
        """matplotlib's loc 'best' (Legend._find_best_position): of its locations in order, the first whose box
        covers the fewest data vertices, markers and line segments (and bars' and texts' boxes)"""
        verts, segs, boxes = [], [], []
        # (a large plot's lines and points as numpy arrays (_BEST_VECTOR points or more, numpy importable): mapped and
        # counted per candidate box with array operations in the scalar loop's order, so the same counts to the bit,
        # where the loop's thousands of interpreted steps per legend dominated a drawing)
        np = None
        if sum(len(p.xs) for p in self.primitives if isinstance(p, (Line, Points)) and not p.options.get("hidden")) >= _BEST_VECTOR:
            try:
                import numpy as np
            except ImportError:
                np = None
        # (every line's and point set's points in one list, mapped and converted once: a plot of many short lines
        # converts once, not per line; nxt marks a point whose next is the same line's)
        allx, ally, nxt = [], [], []
        vx, sa = [], False
        panel_place = P
        for p in self.primitives:
            if p.options.get("hidden"):
                continue
            P = panel_place.of(p)  # (in its own coordinates: matplotlib's transform=)
            if isinstance(p, Text):
                # (a text on the Axes: its box, as matplotlib counts a Text's window extent; none for an annotation
                # of a point outside the axes, which it doesn't draw)
                o = p.options
                if "_xy" in o:  # (an annotation's point read now)
                    from matplotlib._annotations import refresh_xy
                    refresh_xy(p)
                    if o.get("_xy_bad") and "offset" in o:
                        continue
                if o.get("only_inside") is not None and not _inside(P, _anchor(P, *o["only_inside"])):
                    continue
                a = _anchor(P, p.x, p.y, o) if p.x is not None and p.y is not None else None
                if a is None or (not p.string and not o.get("arrow")):
                    continue
                arrow = None
                if o.get("arrow") and o.get("later") is None:
                    # (an annotation's arrow: in its box, as matplotlib's Annotation.get_window_extent)
                    from matplotlib._annotations import arrow_box
                    arrow = arrow_box(p, P, a)
                if not p.string:
                    if arrow:
                        boxes.append((min(arrow[0], a[0]), min(arrow[1], a[1]), max(arrow[2], a[0]), max(arrow[3], a[1])))
                    continue
                x0, y0, x1, y1 = p._extent(a)
                if self.options.get("text_measure") is not None:
                    # (its width as matplotlib's renderer measures DejaVu Sans, where the panel can: pyplot's)
                    w = max(self._text_extent(_rich(s), p._px(), o.get("weight") == "bold")[0] for s in p.string.split("\n"))
                    x0 = {"left": a[0], "right": a[0] - w}.get(o.get("horizontal_alignment", "center"), a[0] - w / 2)
                    x1 = x0 + w
                rot = float(o.get("rotation", 0) or 0)
                if rot % 180 and self.options.get("text_measure") is not None:
                    # (turned: matplotlib's layout of the turned text (_get_layout), y up there)
                    from matplotlib._tight_layout import text_box
                    b = text_box(p.string, p._px() * 0.72, 100, a[0], -a[1], o.get("horizontal_alignment", "center"),
                                 o.get("vertical_alignment", "center"), rot, bold=o.get("weight") == "bold")
                    if b is not None:
                        x0, y0, x1, y1 = b[0], -b[3], b[2], -b[1]
                elif rot % 180:
                    # (turned: the box of the turned text, aligned by ha and va as a whole, as matplotlib's)
                    c, s = abs(math.cos(math.radians(rot))), abs(math.sin(math.radians(rot)))
                    tw, th = (x1 - x0) * c + (y1 - y0) * s, (x1 - x0) * s + (y1 - y0) * c
                    x0 = {"left": a[0], "right": a[0] - tw}.get(o.get("horizontal_alignment", "center"), a[0] - tw / 2)
                    y0 = {"top": a[1], "bottom": a[1] - th, "baseline": a[1] - th}.get(o.get("vertical_alignment", "center"), a[1] - th / 2)
                    x1, y1 = x0 + tw, y0 + th
                if arrow:
                    x0, y0, x1, y1 = min(x0, arrow[0]), min(y0, arrow[1]), max(x1, arrow[2]), max(y1, arrow[3])
                boxes.append((x0, y0, x1, y1))
                continue
            if isinstance(p, (Line, Points)) and np is not None and P is panel_place:
                # (the points zip(xs, ys) pairs, as the scalar loop's: the shorter list's length)
                n = min(len(p.xs), len(p.ys))
                allx += p.xs[:n]
                ally += p.ys[:n]
                nxt += [True] * (n - 1) + [False] if isinstance(p, Line) and n else [False] * n
            elif isinstance(p, (Line, Points)):
                pts = [P.map(x, y, clamp=False) for x, y in zip(p.xs, p.ys)]
                verts += [q for q in pts if q is not None]
                if isinstance(p, Line):
                    segs += [(a, b) for a, b in zip(pts, pts[1:]) if a is not None and b is not None]
            elif isinstance(p, Rects) or (isinstance(p, Polygon) and p.options.get("box_patch")):
                # (each bar, and each rectangle patch, its own box, as matplotlib's; a corner outside a log axis's
                # domain at the box's edge)
                rects = p.rects if isinstance(p, Rects) else [(b[0], b[2], b[1] - b[0], b[3] - b[2]) for b in [p.bbox()] if b]
                def at(x, y):
                    # (a corner at or below 0 on a log axis: at that axis's low edge)
                    if P.xlog and x <= 0:
                        x = min(P.xlo, P.xhi)
                    if P.ylog and y <= 0:
                        y = min(P.ylo, P.yhi)
                    return P.map(x, y, clamp=True)
                for x, y, w_, h_ in rects:
                    a, c = at(x, y), at(x + w_, y + h_)
                    if a is not None and c is not None:
                        boxes.append((min(a[0], c[0]), min(a[1], c[1]), max(a[0], c[0]), max(a[1], c[1])))
            elif isinstance(p, Polygon):
                # (another patch: its outline, vertices and edges, as matplotlib's path of it; each outline of one
                # made of several)
                for rxs, rys in p.rings():
                    pts = [P.map(x, y, clamp=False) for x, y in zip(rxs, rys)]
                    pts = [q for q in pts if q is not None]
                    verts += pts
                    segs += list(zip(pts, pts[1:] + pts[:1]))
            elif isinstance(p, Patches):
                b = p.bbox()
                if b is not None:
                    a, c = P.map(b[0], b[2], clamp=False), P.map(b[1], b[3], clamp=False)
                    if a is not None and c is not None:
                        boxes.append((min(a[0], c[0]), min(a[1], c[1]), max(a[0], c[0]), max(a[1], c[1])))
            elif isinstance(p, AxLine) and math.isfinite(p.value):
                # (a reference line: a segment across its span of the axes, as matplotlib's line in axes coordinates, and
                # as drawn: from the box's own first corner)
                f0, f1 = p.span
                if p.vertical:
                    q = P.map(p.value, P.ylo, clamp=False)
                    if q is not None:
                        segs.append(((q[0], P.frac(0, f0)[1]), (q[0], P.frac(0, f1)[1])))
                else:
                    q = P.map(P.xlo, p.value, clamp=False)
                    if q is not None:
                        segs.append(((P.frac(f0, 0)[0], q[1]), (P.frac(f1, 0)[0], q[1])))

        P = panel_place

        def crosses(a, b, x0, y0, x1, y1):
            # (a segment meeting the box: an end inside, or crossing one of its sides)
            if x0 <= a[0] <= x1 and y0 <= a[1] <= y1 or x0 <= b[0] <= x1 and y0 <= b[1] <= y1:
                return True
            def cut(p, q, r, s):
                d = (q[0] - p[0]) * (s[1] - r[1]) - (q[1] - p[1]) * (s[0] - r[0])
                if d == 0:
                    return False
                t = ((r[0] - p[0]) * (s[1] - r[1]) - (r[1] - p[1]) * (s[0] - r[0])) / d
                u = ((r[0] - p[0]) * (q[1] - p[1]) - (r[1] - p[1]) * (q[0] - p[0])) / d
                return 0 <= t <= 1 and 0 <= u <= 1
            corners = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
            return any(cut(a, b, corners[i], corners[(i + 1) % 4]) for i in range(4))
        if allx:
            # (overflow and invalid values as Python's floats have them, inf and nan, never a warning or an error)
            with np.errstate(all="ignore"):
                px, py, ok = _map_arrays(np, P, allx, ally)
            vx, vy = px[ok], py[ok]
            both = ok[:-1] & ok[1:] & np.array(nxt[:-1], dtype=bool)
            sa = bool(both.any())
            ax_, ay_, bx_, by_ = px[:-1][both], py[:-1][both], px[1:][both], py[1:][both]

        def crosses_count(x0, y0, x1, y1):
            # (crosses() of each segment, as arrays: an end inside, or crossing a side; a side parallel to it never)
            hit = (x0 <= ax_) & (ax_ <= x1) & (y0 <= ay_) & (ay_ <= y1) | (x0 <= bx_) & (bx_ <= x1) & (y0 <= by_) & (by_ <= y1)
            corners = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
            for i in range(4):
                (rx, ry), (sx, sy) = corners[i], corners[(i + 1) % 4]
                d = (bx_ - ax_) * (sy - ry) - (by_ - ay_) * (sx - rx)
                nz = d != 0
                dd = np.where(nz, d, 1.0)
                t = ((rx - ax_) * (sy - ry) - (ry - ay_) * (sx - rx)) / dd
                u = ((rx - ax_) * (by_ - ay_) - (ry - ay_) * (bx_ - ax_)) / dd
                hit = hit | nz & (0 <= t) & (t <= 1) & (0 <= u) & (u <= 1)
            return int(np.count_nonzero(hit))
        if sa:
            crosses_count = _quiet(np, crosses_count)
        best, best_bad = "upper right", None
        for loc in LEGEND_LOCS[1:]:
            x0, y0 = place(loc)
            x1, y1 = x0 + w, y0 + h
            bad = sum(1 for v in verts if x0 <= v[0] <= x1 and y0 <= v[1] <= y1)
            bad += sum(1 for b in boxes if b[0] < x1 and b[2] > x0 and b[1] < y1 and b[3] > y0)
            if len(vx):
                bad += int(np.count_nonzero((x0 <= vx) & (vx <= x1) & (y0 <= vy) & (vy <= y1)))
            # (the segments last, and not counted where the rest already reaches the best: a count only adds, and
            # only a smaller one replaces the best)
            if best_bad is not None and bad >= best_bad:
                continue
            if sa:
                bad += crosses_count(x0, y0, x1, y1)
            bad += sum(1 for a, b in segs if crosses(a, b, x0, y0, x1, y1))
            if best_bad is None or bad < best_bad:
                best, best_bad = loc, bad
                if bad == 0:
                    break
        return best

    def _legend_svg(self, P):
        o = self.options
        if o.get("legend") is False:
            return ""
        if o.get("legend_entries") is not None:
            # (the entries matplotlib's legend() chose when it was called, of
            # whichever axes and whether drawn or not: a hidden artist keeps
            # its text, without a swatch)
            items = list(o["legend_entries"])
        else:
            items = [(p, p.legend()) for p in self.primitives if p.legend()]
        if not items:
            return ""
        mk = o.get("markup")
        title = o.get("legend_title")
        # (the title at its own size, legend(title_fontsize=...): 11 and its line 18 at 10 points, as the entries)
        kt = float(o.get("legend_title_fontsize") or 10) / 10
        if not math.isfinite(kt * 1e6):
            title = None  # (a title size that isn't finite, or so large its geometry overflows: the entries without it)
        th = 18 * kt if title else 0  # (a title's line above the entries)
        # (the entries scaled by their font size, legend(fontsize=...): their text, rows, swatches and gaps, as
        # matplotlib's legend measures them in its font size; the title at its own)
        k = float(o.get("legend_fontsize") or 10) / 10
        if not math.isfinite(k * 1e6):
            return ""  # (a size that isn't finite, or so large its geometry overflows: no legend, never a non-finite coordinate)
        meas = o.get("text_measure")

        # (the entries' weights and the title's: legend(prop={"weight": ...}), set_fontweight)
        lw, title_bold = o.get("legend_weights") or (), o.get("legend_title_weight") == "bold"

        def tw(t, size, bold=False):
            # (a text's width: measured as matplotlib's renderer measures DejaVu Sans where the panel can (pyplot's),
            # else estimated at 0.6 of the size a character; the legend's box, and where 'best' finds room, by it)
            t = mk.plain(t) if mk else str(t)
            return te(t, size, bold)[0] if meas is not None else len(t) * 0.6 * size

        def te(t, size, bold=False):
            return meas(t, size, True) if bold else meas(t, size)  # ((width, ascent, height))
        # (pyplot's: matplotlib's own layout, in its font size's pixels em: a handle 2 em wide and 0.7 em high, 0.8 em
        # to its text, 0.5 em between rows and 0.4 em around them; the others' legends: rows of 18, a text of 11)
        em = 10 * k * 100 / 72 if meas is not None else None
        ts, tt = (em, 10 * kt * 100 / 72) if em is not None else (11 * k, 11 * kt)  # (the entries' and title's sizes)
        hx, hw, tx = (0.4 * em, 2 * em, 3.2 * em) if em is not None else (7 * k, 22 * k, 35 * k)
        # (legend(ncols=n): the entries in n columns, filled top to bottom and then left to right, the first
        # len % n columns one entry longer, as matplotlib's; each column as wide as its widest entry, columnspacing
        # (2 font sizes) between them)
        ncols = max(1, min(int(o.get("legend_ncols") or 1), len(items)))
        per, extra = divmod(len(items), ncols)
        col_x, col_row, cols_w, at = [], [], [], 0
        # (columnspacing, 2 font sizes from one column's text to the next column's handle, as matplotlib's: less the
        # 5 an entry leaves after its text and the 7 before its handle)
        gap = (2 * 10 * 100 / 72 - 12) * k if em is None else 2 * em
        for c in range(ncols):
            n = per + (1 if c < extra else 0)
            cols_w.append(max((tw(s, 11, lw[at + j] if at + j < len(lw) else False) + 40) * k if em is None else
                              tw(s, em, lw[at + j] if at + j < len(lw) else False) + 2.8 * em for j, (_, s) in enumerate(items[at:at + n])))
            at += n
        x, at = 0.0, 0
        for c in range(ncols):
            n = per + (1 if c < extra else 0)
            col_x += [x] * n
            col_row += list(range(n))
            x += cols_w[c] + gap
            at += n
        w = max([sum(cols_w) + gap * (ncols - 1)] + ([tw(str(title), 11 * kt, title_bold) + 16] if title else []))
        h = (per + (1 if extra else 0)) * 18 * k + 8 * k + th
        indent = 0
        if em is not None:
            # (each row as high as its handle or its text, whose line is never less than the font's; the columns' first
            # rows on one baseline; a text of several lines centered on its handle's height)
            w = max([sum(cols_w) + gap * (ncols - 1)] + ([tw(str(title), tt, title_bold)] if title else [])) + 0.8 * em
            _, a1, h1 = te("lp", em)
            indent = (w - 0.8 * em - sum(cols_w) - gap * (ncols - 1)) / 2  # (the entries centered under a wide title)
            boxes = []
            for i, (_, s) in enumerate(items):
                s = mk.plain(s) if mk else str(s)
                _, a, t = te(s, em, i < len(lw) and lw[i])
                down = t - a if "\n" not in s else 0.5 * t - 0.5 * (a1 - (h1 - a1))
                boxes.append((max(0.7 * em, t - down), max(0.0, down), t - down - a))
            _, ta, t = te(str(title), tt, title_bold) if title else (0, 0, 0)
            first = 0.4 * em + (t + 0.5 * em if title else 0.0) + max(b[0] for b, r in zip(boxes, col_row) if r == 0)
            base, at, title_y = [], 0, 0.4 * em + ta
            for i, r in enumerate(col_row):
                at = first if r == 0 else at + boxes[i - 1][1] + 0.5 * em + boxes[i][0]
                base.append(at)  # (each row's baseline, from the legend's top)
            h = max(at + b[1] for at, b in zip(base, boxes)) + 0.4 * em
        loc = o.get("legend_loc") or "upper right"
        if isinstance(loc, int):
            loc = LEGEND_LOCS[loc] if 1 <= loc < len(LEGEND_LOCS) else "upper right"
        anchor = o.get("legend_anchor")
        # (the box the legend is placed in, as matplotlib's: its first corner (x0, y0), y0 the pixel row of its
        # bottom, and its signed width and height (up), so a box of negative width or height (negative spacing)
        # is measured from its own first corner, as transAxes maps it.  bbox_to_anchor: a point (x, y), or a box
        # (x, y, width, height) in axes fractions, whose corners are sorted again as matplotlib's TransformedBbox
        # does (a positive width stays positive in a mirrored box); else the axes' own box)
        if anchor is None:
            mx, my = P.mirror
            x0, cw = (P.left + P.w, -P.w) if mx else (P.left, P.w)
            y0, ch = (P.top, -P.h) if my else (P.top + P.h, P.h)
        else:
            x0, y0 = P.frac(anchor[0], anchor[1])
            cw = ch = 0.0
            if len(anchor) == 4:
                xb, yb = P.frac(anchor[0] + anchor[2], anchor[1] + anchor[3])
                lo, hi = sorted((x0, xb))
                x0, cw = (lo, hi - lo) if anchor[2] >= 0 else (hi, lo - hi)
                lo, hi = sorted((-y0, -yb))
                (u0, u1) = (lo, hi) if anchor[3] >= 0 else (hi, lo)
                y0, ch = -u0, u1 - u0
        if isinstance(loc, tuple):
            # (its lower left corner at those fractions of the box: the axes', or bbox_to_anchor's)
            lx, ly = x0 + loc[0] * cw, y0 - loc[1] * ch - h
        else:
            # (the legend's loc corner or side in that box, borderaxespad (in font sizes: the legend's) inside it,
            # and centred in the directions its loc doesn't name: "center right" is halfway up, "upper center"
            # halfway across; outside the axes as well, where bbox_to_anchor or a negative box puts it; 'best'
            # scored the same way)
            pad = o.get("legend_pad", 0.5 * 10 * 100 / 72 * k if anchor is not None or em is not None else 8 * k)

            def place(loc):
                fx = 0 if "left" in loc else 1 if "right" in loc else 0.5
                fy = 1 if "upper" in loc else 0 if "lower" in loc else 0.5
                return x0 + pad + fx * (cw - 2 * pad - w), y0 - pad - fy * (ch - 2 * pad - h) - h
            if loc == "best":
                loc = self._best_legend_loc(P, place, w, h)
            lx, ly = place(loc)
        self._legend_box = (lx, ly, w, h)  # (render_svg widens the figure to a legend outside it)
        out = ['<g class="sb-legend">']
        if o.get("legend_frame", True):
            out[0] += '<rect x="%s" y="%s" width="%s" height="%s" rx="3" style="fill: var(--sb-legend-bg, #fff)" fill-opacity="0.85" stroke="currentColor" stroke-opacity="0.25"/>' % (
                _fmt(lx), _fmt(ly), _fmt(w), _fmt(h))
        # (matplotlib's texts by their baselines, the others by their middles)
        middle = ' dominant-baseline="middle"' if em is None else ""
        if title:
            out.append('<text x="%s" y="%s" text-anchor="middle"%s font-size="%s"%s>%s</text>' % (
                _fmt(lx + w / 2), _fmt(ly + (13 * kt if em is None else title_y)), middle, _fmt(tt), _BOLD if title_bold else "",
                mk.svg(str(title), tt) if mk else _rich(str(title), title_bold)))
        lx0 = lx
        for i, (p, s) in enumerate(items):
            bold = i < len(lw) and lw[i]
            if em is not None:
                # (the middle of its handle, where a scatter's marker is, and its text's first baseline)
                cy, py, ty = (ly + base[i] - v for v in (0.35 * em, 0.2625 * em, boxes[i][2]))
            lx, i = lx0 + indent + col_x[i], col_row[i]  # (its column and its row in it)
            if em is None:
                cy = py = ty = ly + 13 * k + th + i * 18 * k
            mid = lx + hx + hw / 2
            if p.options.get("color_resolver") is not None:
                p.options.update(p.options["color_resolver"]())  # (colors resolved as the legend is drawn)
            c = _esc(to_color(p.options.get("color"), "#1f77b4"))
            bars = p.options.get("legend_bars")
            if bars is not None:
                # (an errorbar's entry: its bars, in their color, width and alpha (the legend handle's, set_color and
                # the like change them), a vertical one for y errors and a horizontal one for x errors, under its data
                # line's swatch, as matplotlib's HandlerErrorbar draws them)
                bc, bw, bx, by = bars
                # (bw in points, as the handle's get_linewidth reads it; drawn in pixels, 100/72 a point)
                stroke = 'stroke="%s" stroke-width="%s"' % (_esc(to_color(bc, "#1f77b4")), _fmt(float(bw) * (100 / 72)))
                # (the artist's alpha, else an RGBA color's own, as matplotlib's)
                ba = p.options.get("legend_bars_alpha")
                if ba is None and isinstance(bc, tuple) and len(bc) == 4 and float(bc[3]) != 1.0:
                    ba = float(bc[3])
                if ba is not None:
                    stroke += ' stroke-opacity="%s"' % _fmt(ba)
                eh, ev = (7 * k, 5 * k) if em is None else (0.5 * em, 0.5 * em)
                if bx:
                    out.append('<path d="M%s %sh%s" %s/>' % (_fmt(mid - eh), _fmt(cy), _fmt(2 * eh), stroke))
                if by:
                    out.append('<path d="M%s %sv%s" %s/>' % (_fmt(mid), _fmt(cy - ev), _fmt(2 * ev), stroke))
            if p.options.get("hidden"):
                pass  # (an artist not drawn: its text, and an errorbar's bars, no other swatch)
            elif p.kind in ("line", "axline"):
                dash = p.options.get("dash") or DASHES.get(p.options.get("linestyle", "-"))
                out.append('<path d="M%s %sh%s" stroke="%s" stroke-width="%s"%s%s%s/>' % (
                    _fmt(lx + hx), _fmt(cy), _fmt(hw), c, _fmt(p.options.get("thickness", 1.5)),
                    (' stroke-dasharray="%s"' % dash + (' stroke-dashoffset="%s"' % _fmt(p.options["dash_offset"])
                                                        if p.options.get("dash_offset") else "")) if dash else "",
                    ' stroke-opacity="%s"' % _fmt(p.options["alpha"]) if p.options.get("alpha") is not None else "",
                    # (matplotlib's solid lines end half their width past their ends, lines.solid_capstyle)
                    ' stroke-linecap="square"' if em is not None and not dash else ""))
                if p.kind == "line" and p.options.get("marker"):  # (a line with markers: one, in the middle, as matplotlib's)
                    out.append(_swatch_marker(p, p.options["marker"], mid, cy, p.options.get("markersize", 3.5)))
            elif p.kind == "points":
                r = p.options.get("swatch_size", 3.5)
                if em is not None and "swatch_size" not in p.options:
                    # (the points' own size: of several, that of the mean of the largest and smallest area, as
                    # matplotlib's; a line's markers without the line in the middle of the handle)
                    rs = [v for v in p.options.get("sizes") or [p.options.get("size", 3.5)] if v is not None and 0 <= v < 1e5] or [0]
                    r = math.sqrt((max(rs) ** 2 + min(rs) ** 2) / 2)
                    py = cy if getattr(p, "_z_line", None) is not None else py
                out.append(_swatch_marker(p, p.options.get("marker", "o"), mid, py, r))
            else:
                # (a swatch's outline, if its entry asks for one or the patch has an edge; a patch not filled, none)
                ec = to_color(p.options.get("legend_edge") or (p.options.get("edgecolor") if p.kind == "polygon" else None))
                fc = "none" if p.kind == "polygon" and p.options.get("fill") is False else c
                al = p.options.get("alpha")
                if al is not None:
                    # (the artist's alpha replaces a color's own, as matplotlib's: not applied on top of it)
                    ec, fc = _without_alpha(ec), _without_alpha(fc)
                out.append('<rect x="%s" y="%s" width="%s" height="%s" fill="%s"%s%s/>' % (
                    _fmt(lx + hx), _fmt(cy - 5 * k if em is None else cy - 0.35 * em), _fmt(hw), _fmt(10 * k if em is None else 0.7 * em), fc, ' fill-opacity="%s"' % _fmt(al) if al is not None else "",
                    (' stroke="%s" stroke-width="%s"' % (_esc(ec), _fmt_width(p.options.get("thickness", 1)))
                     + (' stroke-opacity="%s"' % _fmt(al) if al is not None else "")
                     + _dash_attrs(p.options, p.options.get("dash") or DASHES.get(p.options.get("linestyle"))
                                   if p.kind == "polygon" else None)) if ec else ""))
            lines = [s] if em is None or mk or "\n" not in str(s) else str(s).split("\n")
            step = te(str(s), em, bold)[2] / len(lines) if len(lines) > 1 else 0
            for j, line in enumerate(lines):
                out.append('<text x="%s" y="%s"%s font-size="%s"%s>%s</text>' % (
                    _fmt(lx + tx), _fmt(ty + j * step), middle, _fmt(ts), _BOLD if bold else "",
                    mk.svg(line, ts) if mk else _rich(line, bold)))
        out.append("</g>")
        return "".join(out)

    def describe(self, xlo, xhi, ylo, yhi, xlog, ylog):
        o = self.options
        parts = []
        plain = o["markup"].plain if o.get("markup") else (lambda s: s)
        if o.get("title"):
            parts.append('"%s"' % (plain(o["title"]) + ("\n" + plain(o["subtitle"][0]) if o.get("subtitle") else "")))
        shown = []
        for p in self.primitives[:8]:
            d, lab = p.describe(), p.kind == "text" and getattr(p, "string", None) or p.legend()
            shown.append(d.replace('"%s"' % lab, '"%s"' % plain(lab), 1) if lab and o.get("markup") else d)
        if len(self.primitives) > 8:
            shown.append("%d more" % (len(self.primitives) - 8))
        parts.append(", ".join(shown) if shown else "empty")
        xl = (" (%s)" % plain(o["xlabel"])) if o.get("xlabel") else ""
        yl = (" (%s)" % plain(o["ylabel"])) if o.get("ylabel") else ""
        # (not a 3-D Axes' 2-D view, which its scene describes with its own ranges: plot_ranges False)
        if o.get("plot_ranges", True):
            parts.append("x%s from %s to %s%s, y%s from %s to %s%s" % (
                xl, _short(xlo), _short(xhi), " log scale" if xlog else "", yl, _short(ylo), _short(yhi), " log scale" if ylog else ""))
        return "; ".join(parts)


def _fill(c):
    """a text's fill attribute for a color, or none for the page's"""
    return ' fill="%s"' % _esc(c) if c else ""


def _short(v):
    s = "%.4g" % v
    return "0" if s == "-0" else s


_ids = [0]


def _next_id():
    _ids[0] += 1
    return _ids[0]


def _tick_angle(r):
    # A tick label's rotation as drawn and laid out: degrees mod 360, as matplotlib's get_rotation reports it (1e20 is
    # 280); None for a non-finite one (nan, inf), whose label matplotlib's renderer draws nowhere and its layout leaves
    # out
    r = float(r or 0) % 360
    return r if math.isfinite(r) else None


def _ytick_turned(s, rot, x, y, right, box):
    # A y tick label s turned rot degrees as matplotlib's default rotation_mode places it, anchored at (x, y): the
    # turned box's right edge there (its left, on a right axis, ha 'left'), its top half an ascent above (va
    # 'center_baseline'); the text drawn from its end nearer the axis, which a width estimated rather than measured then
    # doesn't move off it. box: its (width, ascent, height), Panel._text_extent's
    t = math.radians(rot)
    c, sn = math.cos(t), math.sin(t)
    w, a, h = box
    turn = lambda px, py: (px * c - py * sn, px * sn + py * c)
    xs, ys = zip(*(turn(px, py) for px in (0.0, w) for py in (0.0, -h)))
    ox, oy = min(xs) if right else max(xs), max(ys) - a / 2
    end = (c < -1e-9 if right else c > 1e-9) if abs(c) > 1e-9 else sn > 0
    px, py = turn(w if end else 0.0, -a)
    tx, ty = x + px - ox, y - py + oy
    return '<text x="%s" y="%s" text-anchor="%s" transform="rotate(%s %s %s)">%s</text>' % (
        _fmt(tx), _fmt(ty), "end" if end else "start", _fmt(-rot), _fmt(tx), _fmt(ty), s)


def _strip_tags(s):
    out, inside = [], False
    for ch in s:
        if ch == "<":
            inside = True
        elif ch == ">":
            inside = False
        elif not inside:
            out.append(ch)
    return "".join(out)


def suptitle_place(size):
    """(baseline, room) of a figure's title of this size, in pixels: 20 and 30 up to a size of 20, more for a larger one"""
    y = 20 if size <= 20 else 4 + 0.8 * size
    return y, y + 10


def render_frame(panels, width=640, height=480, title=None, markup=None, title_size=15, title_weight="600", title_own=None):
    """The SVG body (without the <svg> element) and description of panels laid
    out as [(panel, (fx, fy, fw, fh)), ...] in fractions of the figure."""
    width, height = float(width), float(height)
    title_y, top = suptitle_place(title_size) if title else (0, 0)
    body, descs = [], []
    def box(panel, fx, fy, fw, fh):
        if panel.options.get("exact"):
            # (exactly where it was put, in the whole figure: a figure title takes no room from it, as matplotlib's;
            # a box of negative width or height, as negative spacing gives, drawn over the same span, its data
            # reversed below)
            if fw < 0:
                fx, fw = fx + fw, -fw
            if fh < 0:
                fy, fh = fy + fh, -fh
            return fx * width, fy * height, fw * width, fh * height
        return fx * width + 4, top + fy * (height - top) + 2, fw * width - 8, fh * (height - top) - 4
    # (the room a y offset text needs above a plot, given to every panel of its row (the same top and height), so
    # their plot areas stay aligned, as matplotlib's axes keep their places)
    rows, fits = {}, {}
    for panel, (fx, fy, fw, fh) in panels:
        panel._fig = (width, height)
        panel._min_top = 0
        if not panel.options.get("exact") and hasattr(panel, "_margins"):
            key = (round(fy, 6), round(fh, 6))
            b = box(panel, fx, fy, fw, fh)
            top_, bottom_, _, _, room = panel._margins(*b)
            rows[key] = max(rows.get(key, 0), room)
            fits.setdefault(key, []).append((top_, bottom_, b[3]))
    for key, need in rows.items():
        # (shared only if every panel of the row keeps its smallest plot height with it; else each keeps its own,
        # rather than push a neighbor's labels out of the figure)
        if any(h_ - max(t_, need) - b_ < 20 for t_, b_, h_ in fits[key]):
            rows[key] = 0
    for panel, (fx, fy, fw, fh) in panels:
        if not panel.options.get("exact"):
            panel._min_top = rows.get((round(fy, 6), round(fh, 6)), 0)
    hosts = {}
    for panel, (fx, fy, fw, fh) in panels:
        panel._legend_box = None
        # (an exactly placed box of negative width or height, as negative spacing gives: drawn over its span with that
        # axis's data running the other way, as matplotlib's transform maps it)
        flips = [k for k, n in (("xinvert", fw), ("yinvert", fh)) if panel.options.get("exact") and n < 0]
        for k in flips:
            panel.options[k] = not panel.options.get(k)
        panel._mirror = ("xinvert" in flips, "yinvert" in flips)
        try:
            s, d = panel.svg(*box(panel, fx, fy, fw, fh))
        finally:
            for k in flips:
                panel.options[k] = not panel.options.get(k)
            panel._mirror = (False, False)
        if panel.options.get("panel_hidden"):
            continue  # (a matplotlib Axes not visible: laid out, for a twin drawn in its place, and not drawn)
        body.append((panel.options.get("panel_z", 0), s))
        if panel.options.get("overlay"):
            continue  # (a figure's legend (Figure.legend), over the plots: not a plot of its own)
        # (a twin's (twinx) description goes with its host's: one plot with a second y axis)
        host = getattr(panel, "_host_panel", None)
        if host is not None and id(host) in hosts:
            descs[hosts[id(host)]] += "; right y axis: " + d
        else:
            hosts[id(panel)] = len(descs)
            descs.append(d)
    # (drawn in the order of matplotlib's zorders (panel_z), in the order given where they are equal)
    body = [s for _, s in sorted(body, key=lambda b: b[0])]
    if title:
        # (title_own: pyplot's figure title with a place, color, turn or box of its own; over the plots, as matplotlib's)
        if title_own:
            body.append(title_own.svg(width, height, title_y))
        else:
            body.insert(0, '<text x="%s" y="%s" text-anchor="middle" font-size="%s"%s>%s</text>' % (
                _fmt(width / 2), _fmt(title_y), _fmt(title_size), "" if title_weight == "normal" else ' font-weight="%s"' % title_weight,
                markup.svg(title, title_size) if markup else _rich(title, title_weight == "bold")))
    kind = "Plot" if len(descs) == 1 else "Figure with %d plots" % len(descs)
    desc = kind + (' "%s"' % (markup.plain(title) if markup else title) if title else "") + ": " + " | ".join(descs)
    body = "".join(body)
    if ' data-over="' in body:
        from _pdf import draw_marks
        body = draw_marks(body)
    return shift_text(body), desc


# Where a text's letters stand below its y for each dominant-baseline, in Arial: half its x-height, half its ascent
# less its descent, 0.8 of its ascent.
_BASELINES = {"middle": "0.26em", "central": "0.346em", "hanging": "0.724em"}


def shift_text(svg):
    """SVG drawing with its texts' dominant-baseline as a dy, which every renderer follows (librsvg 2.58, Ubuntu
    24.04's, ignores dominant-baseline). A text that starts with a shifted tspan, a script, gets a zero-width space
    first: a browser would take the tspan's dy in place of the text's."""
    import re

    def shifted(m):
        dy = _BASELINES.get(m.group(2))
        return m.group(1) + (' dy="%s"' % dy if dy else "") + m.group(3) + (
            "\u200b" if dy and ' dy="' in m.group(4) else "") + m.group(4)
    return re.sub(r'(<text\b[^>]*) dominant-baseline="(\w+)"([^>]*>)((?:<tspan[^>]*>)*)', shifted, svg)


def unshift_text(svg):
    """shift_text undone, for the PNG and PDF writers: they place a text in their own fonts."""
    import re
    names = {v: k for k, v in _BASELINES.items()}
    if ' data-anchor="' in svg:  # (and _pdf.draw_marks' own places)
        svg = re.sub(r' x="[^"]*" text-anchor="start" data-x="([^"]*)" data-anchor="(\w+)"', r' x="\1" text-anchor="\2"', svg)
        svg = re.sub(r'<tspan x="[^"]*">\u200b</tspan>', "", svg)
        svg = re.sub(r'<tspan x="[^"]*"', "<tspan", svg)
    return re.sub(r'(<text\b[^>]*) dy="([\d.]+em)"', lambda m: '%s dominant-baseline="%s"' % (m.group(1), names[m.group(2)])
                  if m.group(2) in names else m.group(), svg)


def _svg_open(width, height, desc, cls="sb-plot", extra="", x0=0.0, y0=0.0):
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="%s %s %s %s" width="%s" height="%s" role="img" aria-label="%s" '
            'font-family="system-ui, -apple-system, Segoe UI, Helvetica, Arial, sans-serif" font-size="11" fill="currentColor" class="%s"%s>'
            '<title>%s</title>') % (_fmt(x0), _fmt(y0), _fmt(width), _fmt(height), _fmt(width), _fmt(height), _esc(desc), cls, extra, _esc(desc))


def render_svg(panels, width=640, height=480, title=None, markup=None, grow=False, title_size=15, title_weight="600", title_own=None):
    """SVG for panels laid out as [(panel, (fx, fy, fw, fh)), ...] in fractions of the figure. With grow, a
    legend placed outside the figure (bbox_to_anchor) widens it to show the legend, as a notebook's inline
    figure (bbox_inches="tight") does; without, it is cut off at the figure's edge, as savefig's."""
    body, desc = render_frame(panels, width, height, title, markup, title_size, title_weight, title_own)
    x0, y0, x1, y1 = 0.0, 0.0, float(width), float(height)
    for panel, _ in panels:
        b = getattr(panel, "_legend_box", None) if grow else None
        if b is not None:
            x0, y0 = min(x0, b[0] - 4), min(y0, b[1] - 4)
            x1, y1 = max(x1, b[0] + b[2] + 4), max(y1, b[1] + b[3] + 4)
    return _svg_open(x1 - x0, y1 - y0, desc, x0=x0, y0=y0) + body + "</svg>"


def render_animation(frames, width=640, height=480, delay=200, iterations=0):
    """An animated SVG from frames [(body, description), ...] shown `delay`
    milliseconds each.  It plays by itself in a browser (CSS animation, looping;
    `iterations` is a hint for players); a page can instead drive it by
    showing one <g class="sb-frame"> at a time."""
    n = len(frames)
    if n == 0:
        return render_svg([], width, height)
    total = n * delay / 1000.0
    desc = "Animation of %d frames, %s s each; first frame: %s; last frame: %s" % (
        n, _short(delay / 1000.0), frames[0][1], frames[-1][1])
    style = ("<style>.sb-frame{visibility:hidden;animation:sb-frame %ss step-end infinite}"
             "@keyframes sb-frame{0%%{visibility:visible}%s%%{visibility:hidden}}</style>") % (
                 _short(total), _short(100.0 / n))
    out = [_svg_open(float(width), float(height), desc, "sb-plot sb-anim",
                     ' data-frames="%d" data-delay="%d" data-iterations="%d"' % (n, int(delay), int(iterations or 0))), style]
    for k, (body, _) in enumerate(frames):
        out.append('<g class="sb-frame" style="animation-delay:%ss">%s</g>' % (_short(k * delay / 1000.0), body))
    out.append("</svg>")
    return "".join(out)


def describe_svg(svg):
    """The description stored in an SVG made by render_svg."""
    i = svg.find("<title>")
    j = svg.find("</title>")
    if i < 0 or j < 0:
        return ""
    return svg[i + 7:j].replace("&quot;", '"').replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&")


# ------------------------------------------------------------------ output

# ------------------------------------------------------------------ inline figures
# How a figure is shown, in every language: "auto" (the default: its SVG, unless that would be over AUTO_SVG_MAX bytes,
# then a PNG, said in a line under it), "svg", "png" or "both".  A PNG is always drawn at twice the figure's dpi, with
# its size at once in the display's metadata (IPython's "retina"), so it is sharp on a high-density screen.  Set by
# figures() (sagebrush.figures in Python and Sage, sagebrush_figures in MATLAB and Magma) or %config
# InlineBackend.figure_format(s) (lib/_pyjs_magic.py); else the host's (the Jupyter kernel's --figures or
# SAGEBRUSH_FIGURES, src/kernel.ts); else "auto".  A figure's _repr_svg_ and _repr_png_ follow it; its SVG for any
# other use is _sagebrush_svg_ (svg_of).
FIGURE_MODES = ("auto", "svg", "png", "both")
# (1 MiB of SVG text: about CoCalc's limit on a cell's output; a figure with a few curves or a few thousand points is
# far below it)
AUTO_SVG_MAX = 1 << 20


def figure_mode():
    """How figures are shown now: "auto", "svg", "png" or "both"."""
    import builtins
    m = getattr(builtins, "__sagebrush_figures__", None)
    if m is None:
        host = getattr(builtins, "__pyjs_host__", None)
        # (no Sagebrush runtime, CPython with the Python package's copy of this file: its SVG, as before)
        if host is None:
            return "svg"
        m = host("figures")
    return m if m in FIGURE_MODES else "auto"


def figures(mode=None):
    """How figures are shown: "auto" (an SVG, unless it would be over 1 MiB: then a sharp PNG, said under it), "svg",
    "png" (drawn at twice the size, sharp on a high-density screen) or "both"; "reset": the default again.  Without
    an argument, the current one."""
    import builtins
    if mode is None:
        return figure_mode()
    m = str(mode).lower()
    if m == "reset":
        if hasattr(builtins, "__sagebrush_figures__"):
            delattr(builtins, "__sagebrush_figures__")
        return figure_mode()
    if m not in FIGURE_MODES:
        raise ValueError("figures: %r is not a way to show figures: give 'auto', 'svg', 'png' or 'both'" % (mode,))
    builtins.__sagebrush_figures__ = m
    return m


def svg_of(obj):
    """obj's SVG, however figures are shown."""
    f = getattr(obj, "_sagebrush_svg_", None)
    return f() if f is not None else obj._repr_svg_()


def svg_size(svg):
    """An SVG's width and height as written on it (SVG units: pixels at 100 dpi)."""
    import re
    m = re.match(r'<svg [^>]*?width="([^"]*)" height="([^"]*)"', svg)
    if m is None:
        raise ValueError("save: the picture has no size to draw it at")
    return m.group(1), m.group(2)


def svg_png(svg, dpi=None, transparent=False, strict=None):
    """An SVG drawn as PNG bytes by Sagebrush's PNG module (lib/_png.py): dpi pixels per inch, 100 SVG units to the
    inch, default 100, on white unless transparent."""
    import _png
    sw, sh = svg_size(svg)
    try:
        w, h = float(sw) / 100, float(sh) / 100
    except ValueError:
        w = h = float("nan")
    # (a background rectangle sized in percent, a MATLAB figure's: given the picture's own size, which the PNG
    # module's drawing needs)
    svg = svg.replace('<rect width="100%" height="100%"', '<rect width="%s" height="%s"' % (sw, sh), 1)
    # (_png checks the size and dpi, finite and within its limits, first)
    return _png.figure_png(svg, w, h, 100 if dpi is None else dpi, None if transparent else "white", [], strict)


def _mb(n):
    return "%.1f MB" % (n / 1e6) if n >= 1e5 else "%d kB" % round(n / 1e3)


def _svg_bytes(svg):
    """An SVG's size as the display carries it: its UTF-8 bytes."""
    return len(svg.encode("utf-8"))


# (the way a figure is shown, decided once per display by _repr_svg_, which the display asks first, and taken by its
# _repr_png_, which it asks next: (figure, svg or None, (png, metadata) or None, the line to say under it or None))
_plan = [None, None, None, None]


class InlineFigure:
    """A figure shown as figure_mode() says: a subclass gives _sagebrush_svg_ (its SVG), and may give
    _sagebrush_png_(scale) -> (PNG bytes, (width, height) to show it at) (else its SVG drawn).

    A PNG is drawn before it is chosen: a figure whose PNG can't be drawn (a glyph the rasterizer lacks, say) is
    shown as its SVG instead, in "png" mode too, so a figure is always shown; and the line under a PNG is said only
    once that PNG is drawn."""

    def _repr_svg_(self):
        svg, png, note = _plan_of(self)
        _plan[0], _plan[1], _plan[2], _plan[3] = self, svg, png, note
        return svg

    def _repr_png_(self):
        if _plan[0] is self:
            png, note = _plan[2], _plan[3]
        else:
            _, png, note = _plan_of(self)
        _plan[0] = _plan[1] = _plan[2] = _plan[3] = None
        if png is None:
            return None
        if note is not None:
            import builtins
            # (said under the figure, now that its PNG is drawn: the host writes this line after it,
            # src/runtime/index.ts sayNote)
            builtins.__sagebrush_note__ = note
        return png

    def _sagebrush_png_(self, scale):
        svg = self._sagebrush_svg_()
        w, h = svg_size(svg)
        # (strict: a glyph the font lacks raises, and the display shows the SVG, _plan_of)
        return svg_png(svg, 100 * scale, strict=True), (float(w), float(h))


def _plan_of(self):
    """How the figure `self` (one with _sagebrush_svg_ and _sagebrush_png_) is shown now: (svg or None,
    (png, metadata) or None, the line to say under it or None)."""
    m = figure_mode()
    svg = self._sagebrush_svg_()
    if m == "svg" or (m == "auto" and _svg_bytes(svg) <= AUTO_SVG_MAX):
        return svg, None, None
    try:
        png, (w, h) = self._sagebrush_png_(2)
    except Exception:
        # (its PNG couldn't be drawn: its SVG, whatever the mode, and nothing said)
        return svg, None, None
    note = None
    if m == "auto":
        note = ("Shown as a PNG: its SVG would be %s. For an SVG anyway: sagebrush.figures(\"svg\") "
                "(in MATLAB or Magma: sagebrush_figures(\"svg\"))." % _mb(_svg_bytes(svg)))
    return (svg if m == "both" else None), (png, {"width": int(round(w)), "height": int(round(h))}), note


def host_display(obj):
    """Display obj richly if the host can: the browser (pyjs), or under
    CPython a Jupyter kernel (obj has _repr_svg_).  True if displayed."""
    import builtins
    d = getattr(builtins, "__pyjs_display__", None)
    if d is not None:
        return d(obj)
    import sys
    ip = sys.modules.get("IPython")
    shell = ip.get_ipython() if ip is not None and hasattr(ip, "get_ipython") else None
    if shell is not None and getattr(shell, "kernel", None) is not None:
        from IPython.display import display
        display(obj)
        return True
    return False


def show(obj, save_name="plot"):
    """Display obj richly when the host can (the browser, Jupyter); else
    write an SVG file and print its path (the command line)."""
    import builtins
    # (a catalog example, catalog/SCHEMA.md: one line per figure, from the
    # description render_svg stores, the same on every runtime; the runner
    # sets __sagebrush_catalog__ to its count of figures)
    count = getattr(builtins, "__sagebrush_catalog__", None)
    if isinstance(count, list):
        count[0] += 1
        print("[figure %d: %s]" % (count[0], describe_svg(svg_of(obj))))
        return None
    if getattr(builtins, "__sagebrush_doctest__", False):
        return None  # doctests show the repr only, as Sage's do
    shown = host_display(obj)
    if shown:
        return None
    svg = svg_of(obj)
    try:
        import tempfile, os
        fd, path = tempfile.mkstemp(prefix="sagebrush-" + save_name + "-", suffix=".svg")
        os.close(fd)
        with open(path, "w") as f:
            f.write(svg)
    except OSError:  # e.g. a sandbox that may not write files (display printed the repr)
        print("(%s)" % describe_svg(svg)[:300])
        return None
    print("Saved %s (%s)" % (path, describe_svg(svg)[:300]))
    return None


def save_svg(svg, filename):
    if hasattr(filename, "write"):
        filename.write(svg)
        return
    name = str(filename)
    ext = name.rsplit(".", 1)[-1].lower() if "." in name else "svg"
    if ext != "svg":
        raise ValueError("only SVG files can be written (got .%s); use a .svg file name" % ext)
    with open(name, "w") as f:
        f.write(svg)


def save_name(filename):
    """The path a picture is saved to and its lower-case extension, as Sage
    reads them (os.path.splitext: '.pdf' and 'a.b/x' have none). Sage writes
    a name without one as NAME.sobj; no such file here, and nothing is
    written to NAME itself, which may be another file."""
    import os
    name = os.fspath(filename)
    if isinstance(name, bytes):
        return name, None  # (Sage takes no extension given as bytes)
    ext = os.path.splitext(name)[1].lower()
    if not ext:
        raise NotImplementedError("saving a picture as %r (Sage's .sobj files) is not available in Sagebrush: "
                                  "give the file name an extension, such as .svg" % (name + ".sobj"))
    return name, ext[1:]


def save_figure(svg, filename, dpi=None, transparent=False):
    """Sage's Graphics.save: SVG, vector PDF, or PNG at dpi pixels per inch.
    Unknown extensions raise ValueError."""
    if hasattr(filename, "write"):
        return save_svg(svg, filename)
    name, ext = save_name(filename)
    if ext == "svg":
        return save_svg(svg, name)
    if ext == "pdf":
        from _pdf import figure_pdf
        data = figure_pdf(svg, transparent)
    elif ext == "png":
        data = svg_png(svg, dpi, transparent)
    elif ext in ("eps", "pgf", "ps", "sobj"):
        raise NotImplementedError("saving a picture as .%s is not implemented in Sagebrush: use .svg or .png" % ext)
    else:
        raise ValueError("allowed file extensions for images are '.eps', '.pdf', '.pgf', '.png', '.ps', '.sobj', '.svg'!")
    with open(name, "wb") as f:
        f.write(data)


# ------------------------------------------------------------------ sampling

def adaptive_sample(f, a, b, plot_points=200, adaptive_tolerance=0.01, adaptive_recursion=5):
    """Sage's plot sampling: plot_points uniform points, then recursive
    midpoint refinement where the curve bends more than the tolerance (as a
    fraction of the y range).  Failed or non-finite values break the line."""
    def ev(x):
        try:
            y = f(x)
        except (ValueError, ZeroDivisionError, OverflowError, ArithmeticError):
            return None
        if isinstance(y, complex):
            return None if abs(y.imag) > 1e-12 else _finite(y.real)
        return _finite(y)

    a, b = float(a), float(b)
    n = max(2, int(plot_points))
    xs = [a + (b - a) * i / (n - 1) for i in range(n)]
    pts = [(x, ev(x)) for x in xs]
    ys = [y for _, y in pts if y is not None]
    if not ys:
        return [x for x, _ in pts], [None] * len(pts)
    tol = (max(ys) - min(ys)) * adaptive_tolerance

    def refine(p, q, level):
        if level >= adaptive_recursion or p[1] is None or q[1] is None:
            return []
        x = (p[0] + q[0]) / 2
        y = ev(x)
        if y is None:
            return [(x, None)]  # undefined here (a pole): break the line
        if abs((p[1] + q[1]) / 2 - y) > tol:
            m = (x, y)
            return refine(p, m, level + 1) + [m] + refine(m, q, level + 1)
        return []

    out = [pts[0]]
    for i in range(len(pts) - 1):
        out.extend(refine(pts[i], pts[i + 1], 0))
        out.append(pts[i + 1])
    return [p[0] for p in out], [p[1] for p in out]
