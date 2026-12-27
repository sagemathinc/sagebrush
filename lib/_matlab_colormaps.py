"""Colormaps as lists of colors for lib/_matlab_plot.py: rows(name, m) gives m colors (r, g, b), floats in [0, 1], of a
colormap in NAMES.  viridis is the default colormap.

Written from public sources: the interface (a nonnegative whole number m of colors; 256 without one and without a
figure) from the pages of these functions in MathWorks' documentation
(https://www.mathworks.com/help/matlab/ref/jet.html and the others' alike); the colors, but for hot, hsv and turbo, from
matplotlib 3.11.1's freely licensed data (lib/_cmap_data.py), which need not equal MATLAB's.  matplotlib's
documentation (https://matplotlib.org/2.0.2/api/pyplot_summary.html) says that its base colormaps "are derived from
those of the same name provided with Matlab".  viridis is by Nathaniel J. Smith, Stefan van der Walt and Eric Firing,
CC0; turbo is Copyright 2019 Google LLC, Apache-2.0 (author: Anton Mikhailov).

How m colors are taken: matplotlib's own way, Colormap.resampled(m)
(https://matplotlib.org/stable/api/_as_gen/matplotlib.colors.Colormap.html).
 - all but hot, hsv, turbo and viridis are line segments: evaluated anew at m evenly spaced
   points from 0 to 1, both ends included.  For m = 1, the color at 1
   (matplotlib's convention for a table of one entry).
 - viridis is a list of 256 colors: entry min(floor(256 x), 255) at the same
   points x, nothing interpolated.  For m = 1, the color at 0.
 - m = 0 gives no colors: Sagebrush's rule, for every map.

hsv is Sagebrush's own rule, not matplotlib's table, whose two ends are nearly the same red: the m hues k/m of the
color wheel, k = 0 to m - 1, at full saturation and value (see _hue_circle).

hot and turbo follow the tables MathWorks prints: hot(8) in
https://www.mathworks.com/help/matlab/ref/colormap.html (see _hot) and turbo(5) in
https://www.mathworks.com/help/matlab/ref/colormaplist.html (see _turbo).
"""
import operator
from numbers import Real

import _cmap_data

NAMES = ("jet", "hot", "bone", "pink", "copper", "hsv", "gray", "cool", "spring", "summer", "autumn", "winter",
         "viridis", "turbo")
DEFAULT_MAP = "viridis"
DEFAULT_LENGTH = 256  # without a figure; with one, its colormap's length (the caller's part)

PARULA_REFUSAL = ("parula is not available in Sagebrush: its colors are MathWorks' own. "
                  "Use viridis (the default here; colormap parula draws with it too), turbo, or a matrix of your own "
                  "with one row [r g b] per color, values from 0 to 1.")


def _count(m):
    """m as an int; ValueError unless a nonnegative whole number (jet.html:
    "Number of colors, specified as a nonnegative integer"; its data types
    are the integer and floating ones, not logical)."""
    if isinstance(m, Real) and not isinstance(m, bool):
        try:
            n = operator.index(m)
        except TypeError:
            f = float(m)
            n = int(f) if f.is_integer() else -1  # (is_integer: False for NaN and Inf)
        if n >= 0:
            return n
    raise ValueError("the number of colors must be a nonnegative whole number, not %r" % (m,))


def _hue_circle(m):
    """m >= 1 fully saturated colors, their hues k/m, k = 0..m-1, all distinct.

    MathWorks' pages give the start and the order (colormap.html: hsv "starts
    at red and transitions to yellow, bright green, cyan, dark blue, magenta";
    hsv2rgb.html: hue from 0 to 1 is a color wheel, red round to red), not the
    m hues.  Sagebrush's rule: on a circle the smallest gap between m hues is
    at most 1/m, and only equal gaps reach it; starting at red, that is k/m.
    Hue 1 is red again, so it is left out.

    Hue to RGB: the hexagon rule of A. R. Smith, "Color gamut transform
    pairs", SIGGRAPH 1978 (paper not consulted; read at the Wikipedia page
    https://en.wikipedia.org/wiki/HSL_and_HSV, HSV to RGB, S = V = 1): six sides, on each one channel is 1, one 0 and
    one runs linearly.  In whole numbers up to one division, so that primary
    and secondary colors are exact."""
    out = []
    for k in range(m):
        side, r = divmod(6 * k, m)  # 6 k/m = side + r/m
        up, down = r / m, (m - r) / m
        out.append(((1.0, up, 0.0), (down, 1.0, 0.0), (0.0, 1.0, up),
                    (0.0, down, 1.0), (up, 0.0, 1.0), (1.0, 0.0, down))[side])
    return out


def _hot(m):
    """m >= 1 colors from dark red over red and yellow to white.

    colormap.html prints hot(8): red 1/3, 2/3, 1; then green 1/3, 2/3, 1; then
    blue 1/2, 1.  With x = k/8 for row k = 1..8 that is red rising from 0 at
    x = 0 to 1 at 3/8, green from 3/8 to 3/4, blue from 3/4 to 1.  Sagebrush's
    rule for every other m: the same three ramps at x = k/m, k = 1..m.  (The
    page settles m = 8 only.)  Whole numbers up to one division."""
    n = 3 * m
    return [(min(8 * k, n) / n, min(max(8 * k - n, 0), n) / n, max(4 * k - n, 0) / m) for k in range(1, m + 1)]


def _turbo(m):
    """m >= 1 colors: turbo's table of 256 (A. Mikhailov, Google) interpolated
    linearly at m evenly spaced points, first and last entry included.

    colormaplist.html prints turbo(5), and this gives it; the table's author
    names linear interpolation too
    (https://gist.github.com/mikhailov-work/ee72ba4191942acecc03fe6da94fc73f).
    Sagebrush's rule for every other m, and for m = 1: the first entry."""
    table = _cmap_data.table("turbo")
    if m == 1:
        return [table[0]]
    out = []
    for k in range(m):
        i, r = divmod(k * (len(table) - 1), m - 1)
        if r == 0:
            out.append(table[i])
        else:
            f = r / (m - 1)
            out.append(tuple(a + (b - a) * f for a, b in zip(table[i], table[i + 1])))
    return out


_OWN = {"hsv": _hue_circle, "hot": _hot, "turbo": _turbo}


def rows(name, m=DEFAULT_LENGTH):
    """m colors (r, g, b) of the colormap `name`, a new list; see the
    module's text for the rule.  ValueError for parula, a name not in NAMES,
    or an m that is not a nonnegative whole number."""
    if name == "parula":
        raise ValueError(PARULA_REFUSAL)
    if name not in NAMES:
        raise ValueError("unknown colormap %r: the ones here are %s" % (name, ", ".join(NAMES)))
    m = _count(m)
    if m == 0:
        return []
    if name in _OWN:
        return _OWN[name](m)
    if name in _cmap_data._SEG:
        channels = _cmap_data._rows(name)
        if m == 1:
            return [tuple(ch[-1][1] for ch in channels)]
        return list(zip(*(_cmap_data._segment(ch, m) for ch in channels)))
    table = _cmap_data.table(name)
    n = len(table)
    grid = [0.0] if m == 1 else _cmap_data._grid(m)
    return [table[min(int(x * n), n - 1)] for x in grid]
