"""What MATLAB's spy draws, as plain data: the plot of a matrix's nonzero pattern.

Written from public sources, MathWorks' pages (lib/_matlab_plot.py draws the plan):
  [spy]    https://www.mathworks.com/help/matlab/ref/spy.html
  [access] https://www.mathworks.com/help/matlab/math/accessing-sparse-matrices.html
  [plot]   https://www.mathworks.com/help/matlab/ref/plot.html
  [scatter] https://www.mathworks.com/help/matlab/ref/scatter.html
  [axes]   https://www.mathworks.com/help/matlab/ref/matlab.graphics.axis.axes-properties.html
  [pba]    https://www.mathworks.com/help/matlab/ref/pbaspect.html
"Ours" marks a rule that is Sagebrush's own: the default marker (a filled mark
stays readable when small) and its size, the limits 0 to n+1 and 0 to m+1 for
every shape (read off the pages' two pictures), and marks at the edge drawn
whole, over the outline.
"""

import math
import numbers

import numpy as np

# Names in the tables of [spy]. The one-letter "s" and "d" are not in the
# tables: [plot] uses "--gs" for square markers, [scatter] "d" for diamonds.
_MARKERS = {
    "o": "o", "+": "+", "*": "*", ".": ".", "x": "x", "_": "_", "|": "|",
    "^": "^", "v": "v", ">": ">", "<": "<",
    "square": "square", "diamond": "diamond",
    "pentagram": "pentagram", "hexagram": "hexagram",
    "s": "square", "d": "diamond",
}
_COLORS = {
    "red": "r", "green": "g", "blue": "b", "cyan": "c", "magenta": "m",
    "yellow": "y", "black": "k", "white": "w",
    "r": "r", "g": "g", "b": "b", "c": "c", "m": "m", "y": "y", "k": "k", "w": "w",
}
_RGB = {  # the colour table of [plot]
    "r": (1.0, 0.0, 0.0), "g": (0.0, 1.0, 0.0), "b": (0.0, 0.0, 1.0),
    "c": (0.0, 1.0, 1.0), "m": (1.0, 0.0, 1.0), "y": (1.0, 1.0, 0.0),
    "k": (0.0, 0.0, 0.0), "w": (1.0, 1.0, 1.0),
}
# Longest first, so that "red" is not read as "r" and then "ed".
_SYMBOLS = sorted(set(_MARKERS) | set(_COLORS), key=len, reverse=True)

_MAX_ASPECT = 10.0  # [spy], version history R2023a: "a 1-to-10 limit"

# Ours: the default marker's size, in points.
_BOX_POINTS = 240.0  # assumed length of the plot box's longer side
_FILL = 0.8          # a mark's share of the distance between neighbours
_MIN_SIZE = 1.0
_MAX_SIZE = 12.0


def _parse_linespec(text):
    """(marker or None, colour letter or None) of a LineSpec, symbols in any order.

    [spy]: "Marker symbol and color"; "The symbols can appear in any order";
    either may be left out.
    """
    marker = color = None
    if not text:
        raise ValueError("spy: the LineSpec is empty; give a marker, a color or both, such as 'r*'")
    k = 0
    while k < len(text):
        for sym in _SYMBOLS:
            if text.startswith(sym, k):
                break
        else:
            if text[k] in "-:":
                raise ValueError(
                    f"spy: the LineSpec {text!r} has a line style; "
                    "spy draws markers only, so give a marker and a color, such as 'r*'")
            raise ValueError(
                f"spy: cannot read {text[k:]!r} in the LineSpec {text!r}; "
                "it takes a marker and a color, such as 'r*'")
        if sym in _MARKERS:
            if marker is not None:
                raise ValueError(f"spy: the LineSpec {text!r} has more than one marker")
            marker = _MARKERS[sym]
        else:
            if color is not None:
                raise ValueError(f"spy: the LineSpec {text!r} has more than one color")
            color = _COLORS[sym]
        k += len(sym)
    return marker, color


def _parse_size(value):
    """A positive finite number.

    [spy] says "positive integer scalar"; taking fractions too is ours, as
    [plot]'s MarkerSize is any "positive value in points".
    """
    value = float(value)
    if not (math.isfinite(value) and value > 0):
        raise ValueError(f"spy: MarkerSize must be a positive finite number, not {value:g}")
    return value


def _is_number(a):
    return isinstance(a, numbers.Real) and not isinstance(a, (bool, np.bool_))


def _parse_args(args):
    """(marker, colour, size), None where not given.

    [spy] has spy(S), spy(S,LineSpec) and spy(___,MarkerSize): the size is last.
    """
    args = list(args)
    if len(args) > 2:
        raise ValueError("spy: too many arguments; use spy(S,LineSpec,MarkerSize)")
    for a in args:
        if not (isinstance(a, str) or _is_number(a)):
            raise ValueError("spy: after the matrix come a LineSpec (text) and a MarkerSize (a real number)")
    if len(args) == 2 and not (isinstance(args[0], str) and _is_number(args[1])):
        raise ValueError("spy: the order is spy(S,LineSpec,MarkerSize): first the text, then the number")
    marker = color = size = None
    for a in args:
        if isinstance(a, str):
            marker, color = _parse_linespec(a)
        else:
            size = _parse_size(a)
    return marker, color, size


def _dimension(value, name):
    if not _is_number(value) or not math.isfinite(value) or value < 0 or value != int(value):
        raise ValueError(f"spy: {name} must be a nonnegative integer")
    return int(value)


def _positions(values, top, name):
    a = np.asarray(values)
    if a.size == 0:
        return np.zeros(0)
    if a.ndim != 1 or a.dtype.kind not in "iuf":
        raise ValueError(f"spy: the {name} indices must be a list of integers")
    # "not all" also catches NaN
    if not np.all((a >= 1) & (a <= top)) or not np.all(a == np.floor(a)):
        raise ValueError(f"spy: the {name} indices must be integers from 1 to {top}")
    return a.astype(float)


def _box_aspect(m, n):
    """Width : height of the plot box, as pbaspect's [x y z].

    [spy], R2023a: the box follows the matrix's shape, [size(S,2) size(S,1) 1]
    in pbaspect's terms, up to 1 to 10. Lengths of 0 count as 1 (ours: pbaspect
    takes positive values only). Scaled so that the shorter side is 1.
    """
    w, h = max(n, 1), max(m, 1)
    if w >= h:
        return (min(w / h, _MAX_ASPECT), 1.0, 1.0)
    return (1.0, min(h / w, _MAX_ASPECT), 1.0)


def _default_size(m, n, aspect):
    """Ours: 0.8 of the smaller distance between neighbouring rows or columns.

    The distance is taken in a box whose longer side is 240 points, then the size
    is held between 1 and 12 points. It depends on the matrix's size only, which
    [spy] says of MATLAB's default (R2023a) without giving the numbers.
    """
    scale = _BOX_POINTS / max(aspect)
    pitch = min(aspect[0] * scale / (n + 1), aspect[1] * scale / (m + 1))
    return round(min(max(_FILL * pitch, _MIN_SIZE), _MAX_SIZE), 2)


def spy_plan(m, n, ii, jj, args=()):
    """What spy(S, args...) draws, for an m-by-n S with nonzeros at (ii, jj), 1-based.

    Returns a dict:
      x, y          float arrays: the columns and the rows, in the order given
      marker        a name from [spy]'s table; "." by default
      color         a letter of rgbcmykw, or None: the plot's usual first color
      rgb           the same as a triple of [plot]'s table, or None
      linespec      marker and color as text, such as "r*" (no line style)
      line_style    always "none"
      marker_size   in points, the full width of the mark as drawn
      xlim, ylim    (0, n+1) and (0, m+1)
      ydir          "reverse": row 1 is at the top
      plot_box_aspect  (x, y, z) as for pbaspect: relative lengths of the axes
      xlabel        "nz = " and the number of nonzeros
      box           True: an outline around the axes
      clip          False: a mark at the edge is drawn whole, over the outline
    Raises ValueError for arguments outside the documented forms.
    """
    m, n = _dimension(m, "the number of rows"), _dimension(n, "the number of columns")
    marker, color, size = _parse_args(args)
    y, x = _positions(ii, m, "row"), _positions(jj, n, "column")
    if x.size != y.size:
        raise ValueError("spy: there must be as many row indices as column indices")
    marker = marker or "."
    aspect = _box_aspect(m, n)
    return {
        "x": x,
        "y": y,
        "marker": marker,
        "color": color,
        "rgb": _RGB[color] if color else None,
        "linespec": (color or "") + marker,
        "line_style": "none",
        "marker_size": _default_size(m, n, aspect) if size is None else size,
        "xlim": (0.0, float(n + 1)),
        "ylim": (0.0, float(m + 1)),
        "ydir": "reverse",
        "plot_box_aspect": aspect,
        "xlabel": f"nz = {x.size}",
        "box": True,
        "clip": False,
    }
