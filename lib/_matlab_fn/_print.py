"""print's forms that write no file: print('-RGBImage'), the figure as an image array, and the refusals of a printer
and the clipboard (called by print_ of lib/_matlab_plot.py)."""

import re

import numpy as np
import _matlab as _m
import _matlab_plot as _p
from _matlab import _err

# (pixels per inch where print is given none: MathWorks' documented 150 for images)
_DPI = 150


def fileless(nargout, args):
    """what print gives for args without a file name, or None where they are for a file"""
    words = [_m._text(a) for a in args if _m._istext(a)]
    low = [w.lower() for w in words]
    if "-rgbimage" in low:
        return _rgb(args)
    if "-clipboard" in low:
        raise _err("print: Sagebrush can't copy a figure to the clipboard; print('name.svg') writes it to a file.")
    if all(w.startswith("-") for w in words):
        raise _err("print: Sagebrush can't send a figure to a printer; print('name.svg') writes it to a file, "
                   "and cdata = print('-RGBImage') gives its pixels.")
    return None


def _rgb(args):
    """the image: as many pixels as the size of the figure's PaperPosition in inches times the resolution (print's page)"""
    from _matlab_fn._paper import printed
    fig, dpi = None, _DPI
    for a in args:
        w = _m._text(a) if _m._istext(a) else None
        o = w.lower() if w is not None else ""
        if isinstance(a, _p.Figure):
            a.check_valid()
            fig = a
        elif re.fullmatch(r"-f\d+", o):
            n = int(o[2:])
            fig = next((f for f in _p._state["figs"] if f.valid and f.props["Number"] == n), None)
            if fig is None:
                raise _err("print: there is no figure %d." % n)
        elif re.fullmatch(r"-r\d+", o):
            dpi = int(o[2:])
        elif o not in ("-rgbimage", "-image", "-vector", "-opengl", "-painters"):
            raise _err("print: '-RGBImage' goes with a figure, a resolution such as '-r200', '-image' and '-vector' only%s."
                       % ("" if w is None else ", not with '%s'" % w))
    fig = fig or _p.gcf()
    with printed(fig):
        return _image(fig, dpi)


def _image(fig, dpi):
    # (-r0 is the screen's resolution: the figure's own pixels; svg_png counts 100 of them to the inch)
    scale = dpi / _p._UNITS["inches"] if dpi else 1.0
    width, height = (int(v * scale + 1e-8) for v in _p._vec(fig.props["Position"])[2:4])
    if width < 1 or height < 1:
        raise _err("print: the figure's PaperPosition is smaller than a pixel at this resolution.")
    if not fig.axes() and _p._top_title(fig) is None:
        # (nothing on the figure: its color; the SVG of an empty figure has axes)
        rgb = _p._rgbof(fig.props["Color"]) or (1.0, 1.0, 1.0)
        return np.stack([np.full((width, height), int(v * 255 + 0.5), dtype=np.uint8) for v in rgb])
    svg = _p.figure_svg(fig)
    import _sbraster
    from _graphics import svg_png
    try:
        w, h, ch, raw = _sbraster.decode(svg_png(svg, 100 * scale, strict=True))
    except NotImplementedError:
        raise _err("print: the figure has a character that Sagebrush can't draw in an image; print('name.svg') keeps it.") from None
    except ValueError:
        raise _err("print: Sagebrush can't draw an image of %d by %d pixels; a lower resolution makes it smaller." % (height, width)) from None
    a = np.frombuffer(raw, dtype=np.float32).reshape((h, w, ch))
    a = a[:, :, :3] if ch >= 3 else np.concatenate([a[:, :, :1]] * 3, axis=2)
    # (h-by-w-by-3 as MATLAB arrays are kept, the last dimension first)
    return _m._contig(np.floor(a * 255 + 0.5).astype(np.uint8).transpose(2, 1, 0))
