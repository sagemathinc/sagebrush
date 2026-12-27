"""Colormaps as lists of colors for lib/_matlab_plot.py: rows(name, m) gives m colors (r, g, b), floats in [0, 1], of a
colormap in NAMES.  viridis is the default colormap.

Written from public sources: the interface (a nonnegative whole number m of colors; 256 without one and without a
figure) from the pages of these functions in MathWorks' documentation
(https://www.mathworks.com/help/matlab/ref/jet.html and the others' alike), which print no colors; the colors from
matplotlib 3.11.1's freely licensed data (lib/_cmap_data.py), which need not equal MATLAB's.  matplotlib's
documentation (https://matplotlib.org/2.0.2/api/pyplot_summary.html) says that its base colormaps "are derived from
those of the same name provided with Matlab".  viridis is by Nathaniel J. Smith, Stefan van der Walt and Eric Firing,
CC0; turbo is Copyright 2019 Google LLC, Apache-2.0 (author: Anton Mikhailov).

How m colors are taken: matplotlib's own way, Colormap.resampled(m)
(https://matplotlib.org/stable/api/_as_gen/matplotlib.colors.Colormap.html).
 - all but viridis and turbo are line segments: evaluated anew at m evenly spaced
   points from 0 to 1, both ends included.  For m = 1, the color at 1
   (matplotlib's convention for a table of one entry).
 - viridis and turbo are lists of 256 colors: entry min(floor(256 x), 255) at the same
   points x, nothing interpolated.  For m = 1, the color at 0.
 - m = 0 gives no colors: Sagebrush's rule, for every map.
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
    if name in _cmap_data._SEG:
        channels = _cmap_data._rows(name)
        if m == 1:
            return [tuple(ch[-1][1] for ch in channels)]
        return list(zip(*(_cmap_data._segment(ch, m) for ch in channels)))
    table = _cmap_data.table(name)
    n = len(table)
    grid = [0.0] if m == 1 else _cmap_data._grid(m)
    return [table[min(int(x * n), n - 1)] for x in grid]
