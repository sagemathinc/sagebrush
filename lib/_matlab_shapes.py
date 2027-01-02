"""Geometry of bar, barh and hist's bars, sphere, cylinder and pie, for lib/_matlab_plot.py.
Nothing here draws.

Written from public sources: MathWorks' documentation pages, their pictures for order, side and direction only
(https://www.mathworks.com/help/matlab/ref/): bar.html, barh.html, the bar properties, sphere.html, ellipsoid.html,
cylinder.html, pie.html, axis.html, xlim.html, matlab.graphics.axis.axes-properties.html; https://www.mathworks.com/help/matlab/matlab_prog/formatting-strings.html and
https://www.mathworks.com/help/matlab/math/array-indexing.html.  No paper and no other code was used.
"Own rule" always means that no page states it (design/matlab.md lists these rules): the share of a group of bars, the
limits of an axes with bars, the order of a surface's points, what a negative radius of cylinder means, how far a slice moves and where its label stands.
"""
from collections import namedtuple
from fractions import Fraction
import math
import re

import numpy as np

__all__ = ["ShapeError", "bar_geometry", "Bars", "bar_table",
           "bar_limits", "BarLimits", "sphere", "cylinder",
           "pie", "Slice"]


class ShapeError(ValueError):
    """Input that is wrong, or whose meaning the public pages leave open."""


def _real(a, what, gaps=False):
    """`a` as a float array of at most two dimensions, all values finite.

    gaps=True lets NaN pass.
    """
    a = np.asarray(a)
    if a.dtype.kind not in "biuf":
        raise ShapeError(f"{what} must be real numbers")
    if a.ndim > 2:
        raise ShapeError(f"{what} must be a scalar, a vector or a matrix")
    if a.size == 0:
        raise ShapeError(f"{what} must not be empty")
    a = a.astype(float)
    if (np.isinf(a) if gaps else ~np.isfinite(a)).any():
        raise ShapeError(f"{what} must be finite")
    return a


def _count(n):
    """A positive whole number, as sphere's and cylinder's pages ask for n."""
    a = _real(n, "n")
    if a.size != 1 or a.flat[0] != math.floor(a.flat[0]) or a.flat[0] < 1:
        raise ShapeError("n must be a positive whole number")
    return int(a.flat[0])


# ------------------------------------------------------------------ bars

Bars = namedtuple("Bars", "left right bottom top")
Bars.__doc__ = """Arrays of m groups (rows) by k series (columns).

left/right lie along the axis of x, bottom/top along the axis of the values.
barh uses the same numbers with the two axes exchanged.
"""

_STYLES = ("grouped", "stacked", "hist", "histc")


def _group_share(k):
    """Share of the distance d between groups given to a group of k slots.

    Own rule.  At the documented default width 0.8 one series leaves 0.2 d
    blank between bars (bar page).  Half of that always stays as the
    separation between groups; the other half is shared among the k series:

        blank(k) = 0.1 + 0.1/k,   visible extent  S(k) = 0.9 - 0.1/k.

    So S is 0.8 for one series and grows towards 0.9.  With k equal slots of
    pitch p and bars filling 0.8 of a slot, S d = (k - 1 + 0.8) p; hence the
    share k p / d = k (0.9 - 0.1/k) / (k - 0.2), which is the quotient below.
    It is exactly 1 for one series and below 1 for more, so groups of two or
    more series do not touch at any width up to 1, and at the default width
    the blank between groups is over 1.5 times the gap between their bars.
    """
    return (9 * k - 1) / (10 * k - 2)


def bar_table(x, Y):
    """(locations, values): m places and the m-by-k values drawn there.

    Row i of values is the group at locations[i], column j is series j.

    Pages: https://www.mathworks.com/help/matlab/ref/bar.html and barh.html.
    A vector x matches a dimension of Y, the other one holds the series; a
    scalar x with a vector Y is one group.  A matrix x has the size of Y; the
    values within a column are unique; the page advises equal columns "to
    ensure consistent placement of the groups" and shows that
    x = [1980 1980 1980; 1990 1990 1990] is the same chart as [1980 1990].
    So equal columns are reduced to one, and everything else (centre, width,
    stacking) is what bar_geometry does for that vector.

    Refused, as no page says where the bars would go: columns that differ,
    also when they hold the same places in another order; a matrix x of
    another size than Y, also the transposed one; NaN in x.

    Own rules: x=None stands for 1..m; if Y is square its columns are the
    series.  NaN in Y is passed on (bar_geometry itself refuses it).
    """
    Y = _real(Y, "Y", gaps=True)
    vector = Y.ndim < 2 or 1 in Y.shape
    if x is None:
        Y = Y.reshape(-1, 1) if vector else Y
        return np.arange(1.0, len(Y) + 1), Y
    x = _real(x, "x")
    if x.ndim == 2 and 1 not in x.shape:
        if x.shape != Y.shape:
            raise ShapeError(
                "a matrix x must have the size of Y" +
                (": here it has the size of the transpose of Y"
                 if x.T.shape == Y.shape else ""))
        if (np.diff(np.sort(x, axis=0), axis=0) == 0).any():
            raise ShapeError("the values within a column of x must be unique")
        if (x != x[:, :1]).any():
            raise ShapeError("a matrix x whose columns differ is not "
                             "supported: the bar page does not say how its "
                             "groups are placed")
        return x[:, 0].copy(), Y
    x = x.ravel()
    if vector:
        if x.size == 1:                     # one group centred at x
            return x, Y.reshape(1, -1)
        if x.size != Y.size:
            raise ShapeError("x and Y must have the same length")
        Y = Y.reshape(-1, 1)
    elif x.size != Y.shape[0]:              # square Y: columns are series
        if x.size != Y.shape[1]:
            raise ShapeError("the length of x must equal a dimension of Y")
        Y = Y.T
    if (np.diff(np.sort(x)) == 0).any():
        raise ShapeError("the values of x must be unique")
    return x, Y


def bar_geometry(x, Y, width=0.8, style="grouped", base=0):
    """Edges, bottoms and tops of the bars of bar and barh, as a `Bars`.

    Page: https://www.mathworks.com/help/matlab/ref/bar.html -- x in any
    order but unique; a column of Y is a series; width 0.8 is 80% of the
    space from bar to bar, 10% left on each side; width 1 makes the bars of a
    group touch; grouped and hist groups are centred at x; histc groups begin
    at x (its picture); stacked positive values go up from the baseline and
    negative ones down (the picture of the example with negative data).

    Own rules: the space is the smallest distance between neighbouring x, the
    same for all bars, and 1 when there is one group; the share of a group
    (`_group_share`); hist and histc fill the same extent as grouped bars of
    that width, without the gaps.  Rows follow the order of x as given.
    x=None stands for 1..m.
    """
    if style not in _STYLES:
        raise ShapeError("style must be one of " + ", ".join(_STYLES))
    w, b = _real(width, "width"), _real(base, "base")
    if w.size != 1 or not 0 <= w.flat[0] <= 1:
        raise ShapeError("width must be a scalar from 0 to 1")
    if b.size != 1:
        raise ShapeError("base must be a scalar")
    w, b = float(w.flat[0]), float(b.flat[0])
    x, Y = bar_table(x, _real(Y, "Y"))
    m, k = Y.shape
    d = 1.0
    if m > 1:
        with np.errstate(over="ignore"):
            d = float(np.diff(np.sort(x)).min())
        if not math.isfinite(d):
            raise ShapeError("the values of x are too far apart")

    if style == "stacked":
        left = np.repeat((x - d * w / 2)[:, None], k, axis=1)
        right = np.repeat((x + d * w / 2)[:, None], k, axis=1)
        if k == 1:                          # the page: same as grouped
            return Bars(left, right, np.minimum(Y, b), np.maximum(Y, b))
        if b != 0:
            raise ShapeError("stacked bars with a baseline other than 0 are "
                             "not supported: the bar page does not say from "
                             "where their lengths count")
        up = np.cumsum(np.maximum(Y, 0), axis=1)
        down = np.cumsum(np.minimum(Y, 0), axis=1)
        zero = np.zeros((m, 1))
        up0 = np.hstack([zero, up[:, :-1]])
        down0 = np.hstack([zero, down[:, :-1]])
        neg = Y < 0
        return Bars(left, right, np.where(neg, down, up0),
                    np.where(neg, down0, up))

    pitch = d * _group_share(k) / k
    if style == "grouped" and w < 1:
        mid = x[:, None] + pitch * (np.arange(k) - (k - 1) / 2)
        left, right = mid - pitch * w / 2, mid + pitch * w / 2
    else:                                   # bars touch: shared edges
        extent = pitch * (k - 1 + w)
        steps = np.arange(k + 1) / k
        if style != "histc":
            steps = (2 * np.arange(k + 1) - k) / (2 * k)
        edges = x[:, None] + extent * steps
        left, right = edges[:, :-1].copy(), edges[:, 1:].copy()
    return Bars(left, right, np.minimum(Y, b), np.maximum(Y, b))


BarLimits = namedtuple("BarLimits", "xlim ylim step")
BarLimits.__doc__ = """xlim, ylim: (low, high) of the horizontal and the vertical axis, low < high.
step: distance of the ticks the limits along the values were rounded to."""


def _pairs(a, b, what):
    """Lowest and highest value of the known pairs (a, b), or None."""
    a, b = _real(a, what, gaps=True), _real(b, what, gaps=True)
    if a.shape != b.shape:
        raise ShapeError("the edges of the bars must have the same size")
    known = ~(np.isnan(a) | np.isnan(b))
    if not known.any():
        return a.shape, None
    both = np.concatenate([a[known], b[known]])
    return a.shape, (float(both.min()), float(both.max()))


def _span(lo, hi):
    if not math.isfinite(hi - lo):
        raise ShapeError("the bars reach too far apart for an axis")
    return hi - lo


def _nice_step(span):
    """Largest 1, 2 or 5 times a power of ten that fits 5 times into span."""
    most = Fraction(span) / 5 * (1 + Fraction(1, 2 ** 40))
    e = math.floor(math.log10(span)) + 1
    while True:
        for lead in (5, 2, 1):
            step = lead * Fraction(10) ** e
            if step <= most:
                return step
        e -= 1


def _tick_beyond(v, step, span, up):
    """The tick at or next beyond v; v itself if a tick is within rounding."""
    q = Fraction(v) / step
    near = round(q)
    if abs(q - near) * step <= Fraction(span) / 2 ** 40:
        t = float(near * step)
        return max(t, v) if up else min(t, v)
    try:
        return float((math.ceil(q) if up else math.floor(q)) * step)
    except OverflowError:                   # no such number: end at the bar
        return v


def bar_limits(left, right, low, high, base=0, horizontal=False):
    """Automatic axis limits that hold every bar whole, as a `BarLimits`.

    left, right, low, high: the fields of `Bars`, scalars or arrays of one
    size with all series of the axes: bar_limits(*bars, base=b).  The style
    needs no telling, it is in the rectangles.  horizontal=True is for barh:
    the locations then run along the vertical axis (barh.html).

    Pages: https://www.mathworks.com/help/matlab/ref/xlim.html, axis.html and
    matlab.graphics.axis.axes-properties.html.  Automatic limits by default
    meet the ticks closest to the data without excluding any; how ticks are
    chosen is not said, and "the appearance might vary" with the kind of
    chart.  bar.html and barh.html say nothing about limits.

    Own rules:
    * Values: from the lowest to the highest end of a bar, the base value
      included because bars are read from it, then outward to multiples of
      the largest step 1, 2 or 5 times a power of ten that fits five times
      into that range.  Labels stay short, and the blank added at an end is
      less than a sixth of the axis.
    * All ends at the base value: from there 1 upward, so that base 0 gives
      0 to 1, the documented default of XLim.
    * Locations: the extent of the bars and 1/20 of it on each side.  The
      sides of bars are not values to read, so they need no ticks; a margin
      shows that the outer bars end there, and a share keeps 10/11 of the
      axis for bars whatever their number.  A single bar of width 0 gets 1/2
      on each side, half the distance bar_geometry takes for one group.
    * Both spans are widened where neighbouring floats lie too far apart.
    * NaN is a gap: a bar with unknown height keeps its place along the
      locations and does not count along the values.  Infinite edges, no
      known location, and a range beyond the floats are refused.
    """
    b = _real(base, "base")
    if b.size != 1:
        raise ShapeError("base must be a scalar")
    b = float(b.flat[0])
    size, places = _pairs(left, right, "the sides of the bars")
    size2, ends = _pairs(low, high, "the ends of the bars")
    if size != size2:
        raise ShapeError("the edges of the bars must have the same size")
    if places is None:
        raise ShapeError("no bar has a known location")

    lo, hi = places
    margin = max(_span(lo, hi) / 20 if hi > lo else 0.5,
                 4 * float(np.spacing(max(abs(lo), abs(hi)))))
    along = (lo - margin, hi + margin)
    _span(*along)

    lo, hi = (b, b) if ends is None else (min(ends[0], b), max(ends[1], b))
    if lo == hi:
        hi = lo + max(1.0, 8 * float(np.spacing(abs(lo))))
    span = _span(lo, hi)
    step = _nice_step(span)
    values = (_tick_beyond(lo, step, span, False),
              _tick_beyond(hi, step, span, True))
    _span(*values)
    # a step below the smallest float cannot be told; then take the range
    step = float(step) or span
    if horizontal:
        return BarLimits(values, along, step)
    return BarLimits(along, values, step)


# ---------------------------------------------------------------- circle

def _circle(turn):
    """(cos, sin) of 2 pi turn, for an exact Fraction of a turn.

    The angle is reduced exactly to a quarter and a rest of at most an eighth
    of a turn, so the axis points are exact, whole turns agree, and mirrored
    angles give mirrored values bit for bit.
    """
    quarter = math.floor(4 * turn + Fraction(1, 2))
    rest = turn - Fraction(quarter, 4)
    if abs(rest) == Fraction(1, 8):
        c = math.sqrt(0.5)
        s = math.copysign(c, rest)
    else:
        a = 2 * math.pi * float(rest)
        c, s = math.cos(a), math.sin(a)
    c, s = ((c, s), (-s, c), (-c, -s), (s, -c))[quarter % 4]
    return c + 0.0, s + 0.0                 # no negative zeros


def _ring(n):
    p = np.array([_circle(Fraction(j, n)) for j in range(n + 1)])
    return p[:, 0], p[:, 1]


def sphere(n=20):
    """X, Y, Z of the unit sphere, each (n+1)-by-(n+1), with n-by-n faces.

    Page: https://www.mathworks.com/help/matlab/ref/sphere.html (radius 1,
    sizes, default 20).  Own rules: rows are equally spaced latitudes from
    the south pole up, columns equally spaced longitudes from the positive
    x axis counterclockwise, the last column repeating the first.
    """
    n = _count(n)
    lat = np.array([_circle(Fraction(2 * i - n, 4 * n)) for i in range(n + 1)])
    c, s = _ring(n)
    X = np.outer(lat[:, 0], c) + 0.0
    Y = np.outer(lat[:, 0], s) + 0.0
    return X, Y, np.repeat(lat[:, 1:], n + 1, axis=1)


def cylinder(r=1, n=20):
    """X, Y, Z of a cylinder of unit height with profile r, m-by-(n+1).

    Page: https://www.mathworks.com/help/matlab/ref/cylinder.html (r holds
    the radii at equally spaced heights, m = numel(r), a scalar r gives
    m = 2, n equally spaced points around, bases parallel to the xy-plane).
    Own rules: the first radius is at z = 0 and the last at z = 1; columns go
    round as in `sphere`.  The page does not speak of negative radii; here
    x = r cos(t), y = r sin(t) holds for either sign, so a negative radius
    is the circle of radius |r| begun half a turn further on.  A profile that
    changes sign thus runs straight through the axis, without the kink that
    |r| would give, and a rounding error below 0 moves a point no further
    than its own size.  NaN and infinite radii are refused: they have no
    point on the surface, and the page does not say that they leave a gap.
    """
    n = _count(n)
    r = _real(r, "r")
    if r.ndim == 2 and 1 not in r.shape:
        raise ShapeError("r must be a scalar or a vector")
    r = r.ravel()
    if r.size == 1:
        r = np.repeat(r, 2)
    c, s = _ring(n)
    z = np.arange(r.size) / (r.size - 1)
    return (np.outer(r, c) + 0.0, np.outer(r, s) + 0.0,
            np.repeat(z[:, None], n + 1, axis=1))


# ------------------------------------------------------------------- pie

Slice = namedtuple("Slice", "fraction start end offset x y "
                            "label label_x label_y halign valign")
Slice.__doc__ = """One slice; the pie has radius 1 and its centre at (0, 0).

fraction: share of the whole circle.  start, end: angles in radians in the
usual sense (counterclockwise from the positive x axis; the top is pi/2).
offset: (dx, dy) of an exploded slice, already added to x, y and the label.
x, y: closed outline.  halign 'left'/'center'/'right' and valign
'bottom'/'middle'/'top' name the part of the text put at label_x, label_y.
"""

# Own choices.
EXPLODE = 1 / 8             # distance an exploded slice moves
LABEL_RADIUS = 1 + 1 / 16   # distance of the label's anchor from the centre
STEPS_PER_TURN = 180        # arc steps of at most 2 degrees


def _percent_format(fmt):
    """Function writing one percentage, for a format as pie's page has it."""
    m = re.fullmatch(r"((?:[^%\\]|%%)*)%([-+#]*)(\d*)(?:\.(\d*))?([feg])"
                     r"((?:[^%\\]|%%)*)", fmt)
    if not m:
        raise ShapeError(f"unsupported label format {fmt!r}: one %f, %e or "
                         "%g with flags + - #, width and precision is "
                         "supported, and %% for a percent sign")
    before, flags, wide, prec, conv, after = m.groups()
    digits = 6 if prec is None else int(prec or 0)
    if digits > 100 or int(wide or 0) > 1000:
        raise ShapeError("label format too wide")
    before, after = before.replace("%%", "%"), after.replace("%%", "%")

    def write(v):
        if conv == "g":
            # pie's page: precision = most decimal places; the page on
            # formatting text: significant digits.  Answer where they agree.
            if float(f"{v:.{digits or 1}g}") != float(f"{v:.{digits}f}"):
                raise ShapeError(
                    f"%g with precision {digits} is not settled for {v:g}: "
                    "MathWorks' pages describe it in two ways; use %f")
        body = f"%{flags}{wide}.{digits}{conv}" % v
        return before + body + after
    return write


def pie(values, explode=None, labels=None):
    """The slices of pie(values, explode, labels), a list of `Slice`.

    Page: https://www.mathworks.com/help/matlab/ref/pie.html -- a sum of at
    most 1 makes the values the fractions themselves (a partial pie below 1),
    otherwise they are divided by their sum; nonzero explode moves a slice
    out from the centre; labels are one text per slice or a format for the
    percentage, by default '%.0f%%'; zero values keep a slice and a label;
    values must be finite.  The page's pictures start at the top and go
    counterclockwise.  Matrices are read column by column.

    Negative values are refused: the page does not say what they mean.
    """
    v = _real(values, "the values of pie")
    shape = v.shape
    v = v.ravel(order="F").tolist()
    if min(v) < 0:
        raise ShapeError("negative values are not supported: pie's page "
                         "does not say how they are drawn")
    n = len(v)
    if explode is None or np.size(explode) == 0:
        out = [False] * n
    else:
        e = _real(explode, "explode")
        same = e.shape == shape or (e.size == n and max(e.shape, default=1)
                                    == n == max(shape, default=1))
        if not same:
            raise ShapeError("explode must have the size of the values")
        out = (e.ravel(order="F") != 0).tolist()

    big = max(v)
    if big > 1:                             # no overflow in the sum
        v = [t / big for t in v]
    total = math.fsum(v)
    if big > 1 or total > 1:
        v = [t / total for t in v]
        whole = True
    else:
        # Own rule: decimal fractions meant to add up to 1 close the circle.
        whole = 1 - total <= n * 2.0 ** -52
    ends = [0.0] + [min(1.0, math.fsum(v[:i + 1])) for i in range(n)]
    if whole:                               # also trailing zero slices
        last = max(i for i in range(n) if v[i] > 0)
        ends[last + 1:] = [1.0] * (n - last)

    if labels is None:
        labels = "%.0f%%"
    if isinstance(labels, str) and "%" in labels:
        write = _percent_format(labels)
        texts = [write(100 * t) for t in v]
    else:
        texts = [labels] if isinstance(labels, str) else list(labels)
        if not all(isinstance(t, str) for t in texts):
            raise ShapeError("labels must be texts or a format")
        if len(texts) != n:
            raise ShapeError("there must be as many labels as values")

    def rim(turn):                          # counterclockwise from the top
        return _circle(Fraction(turn) + Fraction(1, 4))

    slices = []
    for i in range(n):
        a, b = ends[i], ends[i + 1]
        steps = max(1, math.ceil((b - a) * STEPS_PER_TURN)) if b > a else 0
        pts = [rim(a)]
        pts += [rim(a + (b - a) * j / steps) for j in range(1, steps)]
        if steps:
            pts.append(rim(b))
        if not (a == 0 and b == 1):         # a full circle has no radius line
            pts = [(0.0, 0.0)] + pts + [(0.0, 0.0)]
        ux, uy = rim((a + b) / 2)
        dx, dy = (EXPLODE * ux, EXPLODE * uy) if out[i] else (0.0, 0.0)
        lx, ly = LABEL_RADIUS * ux, LABEL_RADIUS * uy
        # The text box begins at the anchor and lies beyond a line or corner
        # that is wholly outside the circle, whatever the length of the text.
        h = "center" if abs(ly) >= 1 else "left" if lx > 0 else "right"
        t = "middle" if abs(lx) >= 1 else "bottom" if ly > 0 else "top"
        slices.append(Slice(
            v[i], math.pi / 2 + 2 * math.pi * a, math.pi / 2 + 2 * math.pi * b,
            (dx, dy), np.array([p[0] + dx for p in pts]),
            np.array([p[1] + dy for p in pts]),
            texts[i], lx + dx, ly + dy, h, t))
    return slices
