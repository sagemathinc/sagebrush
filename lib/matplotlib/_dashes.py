"""A linestyle's dashes, for lines, shapes' outlines and grids: a module of its own, as every themed Axes reads them."""

_LS_NAMES = {"-": "solid", "--": "dashed", "-.": "dashdot", ":": "dotted", "solid": "solid", "dashed": "dashed",
             "dashdot": "dashdot", "dotted": "dotted", "None": "solid", "none": "solid", " ": "solid", "": "solid"}


def _dash_pattern(ls):
    """(offset, dashes) of a linestyle in widths of its line, (0, None) for a solid one: a name's from rcParams.  Ported
    from Matplotlib 3.11.1 (lines._get_dash_pattern), Matplotlib License (PSF-based)."""
    from matplotlib import rcParams
    off, seq = 0, None
    if isinstance(ls, str):
        if ls not in _LS_NAMES:
            raise ValueError("Unrecognized linestyle: %r" % (ls,))
        if _LS_NAMES[ls] != "solid":
            seq = rcParams["lines.%s_pattern" % _LS_NAMES[ls]]
    elif isinstance(ls, tuple):
        off, seq = ls
        if off is None:
            raise ValueError("Unrecognized linestyle: %r" % (ls,))
    else:
        raise ValueError("Unrecognized linestyle: %r" % (ls,))
    if seq is None:
        return off, None
    seq = list(seq)
    whole = sum(seq)
    return (off % whole if whole else off), [float(v) for v in seq]


def _dash_px(dash):
    """(dasharray, offset) of an SVG outline, in pixels at 100 an inch, from (offset, dashes) in points"""
    off, seq = dash
    if not seq or any(v < 0 for v in seq) or not sum(seq):
        return None, 0
    px = lambda v: ("%.2f" % (v * 100 / 72)).rstrip("0").rstrip(".")
    return ",".join(map(px, seq)), float(off) * 100 / 72
