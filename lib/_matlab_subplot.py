"""Inner Position of the axes made by subplot(m,n,p), in normalized units (lib/_matlab_plot.py).

Written from public sources: MathWorks' subplot page
(https://www.mathworks.com/help/matlab/ref/subplot.html): the m-by-n grid;
positions numbered along the rows, the top row first; a vector p spans the
whole rectangle around the positions listed (subplot(2,3,[2,6]) covers 2, 3, 5
and 6).  Its axes properties page (.../ref/matlab.graphics.axis.axes-properties.html):
Position = [left bottom width height], by default [0.13 0.11 0.775 0.815];
titles and axis labels are 1.1 times the axes font size; one point is 1/72
inch, a pixel 1/96 inch.  Its figure page: 560 by 420 pixels.

The gaps between cells are not documented.  They are Sagebrush's own rule:
the room for the text that has to fit there, with our estimates of a line's
height (1.2 font sizes), a digit's width (0.56) and a clear space (0.25), for
a 10 point font.  That is 0.1457 of the figure's height and 0.11 of its width,
and never more than the cell beside the gap.
"""
import math
from numbers import Integral, Real

DEFAULT_AREA = (0.13, 0.11, 0.775, 0.815)

# The reference: 10 point axes font in a figure of 560 by 420 pixels.
_FIGURE = (560, 420)
_FONT = 10.0
_LABEL = 1.1 * _FONT        # title and axis labels
_LINE = 1.2                 # line height, in font sizes
_DIGIT = 0.56               # width of a digit, in font sizes
_PAD = 0.25 * _FONT         # clear space between two items
_PX = 96 / 72               # pixels per point

# Between two rows, downwards: pad, x tick labels, x label, pad, title of the
# axes below, pad.
_ROW_GAP = ((_LINE * (_FONT + 2 * _LABEL) + 3 * _PAD) * _PX) / _FIGURE[1]
# Between two columns, rightwards: half of a two-digit x tick label that
# sticks out of the left axes, pad, y label (rotated), y tick labels of four
# characters, pad.
_COLUMN_GAP = ((_DIGIT * _FONT * (1 + 4) + _LINE * _LABEL + 2 * _PAD) * _PX
               ) / _FIGURE[0]


def _positive_integer(value, name):
    if isinstance(value, Integral) and not isinstance(value, bool):
        whole = int(value)
    elif (isinstance(value, Real) and not isinstance(value, bool)
          and math.isfinite(value) and value == math.floor(value)):
        whole = int(value)
    else:
        raise ValueError(f"subplot: {name} must be a positive integer")
    if whole < 1:
        raise ValueError(f"subplot: {name} must be a positive integer")
    return whole


def _cells(count, extent, text_gap):
    """Size of a cell and gap: count*cell + (count-1)*gap == extent.

    The gap is text_gap, but never wider than the cell itself.
    """
    cell = (extent - (count - 1) * text_gap) / count
    if cell >= text_gap:
        return cell, text_gap
    cell = extent / (2 * count - 1)
    return cell, cell


def _span(first, last, count, start, extent, text_gap):
    """Start and length of cells first..last (from 0, in rising coordinates)."""
    if first == 0 and last == count - 1:
        return start, extent    # the outside exactly, without rounding
    cell, gap = _cells(count, extent, text_gap)
    return (start + first * (cell + gap),
            (last - first + 1) * cell + (last - first) * gap)


def position(m, n, p, area=DEFAULT_AREA):
    """[left, bottom, width, height] of the axes of subplot(m,n,p).

    p is a positive integer or a non-empty flat list of them, each at most
    m*n; the order and repetitions don't matter. ValueError otherwise.
    """
    m = _positive_integer(m, "the number of rows")
    n = _positive_integer(n, "the number of columns")
    if isinstance(p, (str, bytes)):
        raise ValueError("subplot: the position must be a positive integer")
    try:
        listed = list(p)
    except TypeError:
        listed = [p]
    if not listed:
        raise ValueError("subplot: the list of positions is empty")
    listed = [_positive_integer(k, "each position") for k in listed]
    if max(listed) > m * n:
        raise ValueError(f"subplot: position {max(listed)} is outside the "
                         f"{m}-by-{n} grid, which has {m * n} positions")
    try:
        left, bottom, width, height = (float(v) for v in area)
    except (TypeError, ValueError):
        raise ValueError("subplot: area must be four numbers") from None
    if not (all(map(math.isfinite, (left, bottom, width, height)))
            and width > 0 and height > 0):
        raise ValueError("subplot: area must be finite, with positive width "
                         "and height")

    rows = [(k - 1) // n for k in listed]        # 0 is the top row
    columns = [(k - 1) % n for k in listed]
    x, w = _span(min(columns), max(columns), n, left, width, _COLUMN_GAP)
    y, h = _span(m - 1 - max(rows), m - 1 - min(rows), m, bottom, height,
                 _ROW_GAP)
    return [x, y, w, h]
