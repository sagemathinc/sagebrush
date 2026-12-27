"""A figure's paper properties (lib/_matlab_plot.py's Figure hands them over): the page a figure is printed on.

The rules are those of MATLAB's public figure properties page: PaperPositionMode 'auto' prints the figure at its size on
the screen, centered, and 'manual' at that of PaperPosition, whose width and height count for files too; setting
PaperType sets PaperSize, and setting PaperSize the matching type or '<custom>'; the longest side is vertical in
'portrait' and horizontal in 'landscape'.  PaperSize and PaperPosition are kept in inches and read in PaperUnits.  The
defaults are the page's for the United States (inches, US letter)."""

import contextlib
import math

import _matlab as _m
import _matlab_plot as _p
from _matlab import _err, _istext, _text

_CM = ("a0 84.1 118.9 a1 59.4 84.1 a2 42 59.4 a3 29.7 42 a4 21 29.7 a5 14.8 21 b0 102.9 145.6 b1 72.8 102.8 b2 51.4 72.8 "
       "b3 36.4 51.4 b4 25.7 36.4 b5 18.2 25.7").split()
_IN = ("usletter 8.5 11 uslegal 8.5 14 tabloid 11 17 arch-a 9 12 arch-b 12 18 arch-c 18 24 arch-d 24 36 arch-e 36 48 a 8.5 11 "
       "b 11 17 c 17 22 d 22 34 e 34 43").split()
TYPES = {}
for _t, _u in ((_IN, 1.0), (_CM, 2.54)):
    for _i in range(0, len(_t), 3):
        TYPES[_t[_i]] = (float(_t[_i + 1]) / _u, float(_t[_i + 2]) / _u)
_PER_INCH = {"inches": 1.0, "centimeters": 2.54, "points": 72.0, "normalized": None}


def _word(k, value, words):
    t = _text(value).lower() if _istext(value) else ""
    if t not in words:
        raise _err("%s must be one of %s." % (k, ", ".join("'%s'" % w for w in words)))
    return t


def _numbers(k, value, n, positive):
    v = _p._vec(value) if _m._isnumlike(value) and not _istext(value) else []
    if len(v) != n or not all(math.isfinite(t) for t in v) or not all(t > 0 for t in v[positive:]):
        raise _err("%s must be %d finite numbers, the width and height positive." % (k, n))
    return v


def _tidy(x):
    # (a length given in centimeters comes back as it was given: 15 digits, which every such decimal survives)
    return float("%.15g" % x)


def size(f):
    """the page's [width, height] in inches"""
    return _p._vec(f.props["PaperSize"])


def position(f):
    """[left, bottom, width, height] of the figure on the page, in inches"""
    if _text(f.props["PaperPositionMode"]) == "manual":
        return _p._vec(f.props["PaperPosition"])
    w, h = (t / 96 for t in _p._fig_size(f))
    W, H = size(f)
    return [(W - w) / 2, (H - h) / 2, w, h]


@contextlib.contextmanager
def printed(f):
    """f at the size it is printed and saved in: with the mode 'manual' PaperPosition's width and height, 96 pixels to the
    inch, on the screen's figure otherwise. Its letters and lines keep their sizes, as in a window made that large"""
    if _text(f.props["PaperPositionMode"]) != "manual":
        yield
        return
    w, h = (_tidy(t * 96) for t in position(f)[2:])
    old, units = f.props["Position"], f.props["Units"]
    axes = [(a, "manual_pos" in a.__dict__, a.__dict__.get("manual_pos")) for a in f.axes()]
    try:
        f.props["Units"] = _m.Char("pixels")
        f.set_prop("Position", _p._colvec([1.0, 1.0, w, h]))
        f.props["Units"] = units
        yield
    finally:
        f.props.update(Position=old, Units=units)
        for a, had, at in axes:
            a.__dict__.pop("manual_pos", None)
            if had:
                a.manual_pos = at


def _turn(f, v):
    """the page's size in inches; a PaperPosition in the units 'normalized' stays the same part of it (the page)"""
    W, H = size(f)
    f.props["PaperSize"] = _p._colvec(v)
    if _text(f.props["PaperUnits"]) == "normalized" and _text(f.props["PaperPositionMode"]) == "manual":
        x, y, w, h = _p._vec(f.props["PaperPosition"])
        f.props["PaperPosition"] = _p._colvec([x / W * v[0], y / H * v[1], w / W * v[0], h / H * v[1]])


def place(f, v):
    """the figure's position on the page, in inches"""
    if v[2] <= 0 or v[3] <= 0:
        raise _err("The page is too small for a margin of a quarter of an inch.")
    f.props["PaperPosition"] = _p._colvec(v)
    f.props["PaperPositionMode"] = _m.Char("manual")


def filled(f):
    """the position that fills the page but for a margin of 0.25 inches"""
    W, H = size(f)
    return [0.25, 0.25, W - 0.5, H - 0.5]


def get(f, k):
    if k not in ("PaperSize", "PaperPosition"):
        return f.props[k]
    v = size(f) if k == "PaperSize" else position(f)
    u = _PER_INCH[_text(f.props["PaperUnits"])]
    if u is None:
        W, H = size(f)
        v = [t / s for t, s in zip(v, (W, H, W, H))]
    elif u != 1:
        v = [_tidy(t * u) for t in v]
    return _p._colvec(v)


def put(f, k, value):
    props = f.props
    if k == "PaperUnits":
        props[k] = _m.Char(_word(k, value, list(_PER_INCH)))
        return
    if k == "PaperPositionMode":
        t = _word(k, value, ("auto", "manual"))
        if t == "manual":
            # (the place it has now, which from then on doesn't follow the screen's size)
            props["PaperPosition"] = _p._colvec(position(f))
        props[k] = _m.Char(t)
        return
    if k == "PaperOrientation":
        t = _word(k, value, ("portrait", "landscape"))
        props[k] = _m.Char(t)
        _turn(f, sorted(size(f), reverse=t == "landscape"))
        return
    if k == "PaperType":
        t = _word(k, value, list(TYPES))
        props[k] = _m.Char(t)
        _turn(f, sorted(TYPES[t], reverse=_text(props["PaperOrientation"]) == "landscape"))
        return
    u = _PER_INCH[_text(props["PaperUnits"])]
    if k == "PaperSize":
        if u is None:
            raise _err("PaperSize can't be set while PaperUnits is 'normalized'.")
        v = [t / u for t in _numbers(k, value, 2, 0)]
        across = _text(props["PaperOrientation"]) == "landscape"
        same = [n for n, s in TYPES.items() if all(abs(a - b) <= 1e-6 * b for a, b in zip(v, s[::-1] if across else s))]
        props[k] = _p._colvec(v)
        props["PaperType"] = _m.Char(same[0] if same else "<custom>")
        return
    v = _numbers(k, value, 4, 2)
    W, H = size(f)
    place(f, [t / u for t in v] if u else [t * s for t, s in zip(v, (W, H, W, H))])
