"""Base graphics (design/rill.md A5): plot(), points(), lines() and abline(), drawn with lib/_graphics.py, Sagebrush's
own SVG renderer, as the other modes' figures are.

What R does, observed with the corpus oracle (R 4.5.3) as a black box and read in R's documentation (?plot.default,
?plot.xy, ?points, ?lines, ?abline, ?par):

- plot(x, y) starts a new page; points(), lines() and abline() draw on the current one, and with none R's error is
  "plot.new has not been called yet".
- The axes cover the data's range extended by 4% at each end (par's xaxs = "r"); their ticks are the "pretty"
  values inside that range, labelled as format() writes them.
- plot(x) alone plots x against its index: xlab "Index", ylab x's expression.  Without xlab and ylab the labels are
  the arguments' expressions, deparsed.
- Each of these returns NULL, invisibly.

Where the figure goes: a session shows figures only when its host asked for them (host_shows_figures, which the R
notebook, the Jupyter kernel and the command line call when they start a session): the page drawn by a cell is
shown once, at the end of that cell (show_figure), as an SVG in the notebook's display protocol; a program run by
the command line is one cell, each page it replaces shown when replaced, as SVG files (sagebrush --figures DIR keeps
them; Rscript writes Rplots.pdf).  Without that, nothing is drawn or printed.
"""

import copy
import math

import _graphics

from . import fmt, mem
from .args import Closure, DOTS, match
from .eval import MISSING, PLAIN, NotSupported, RError
from .values import NULL, Lang, RList, RVector, Sym, has_class, sym

# the page size, in pixels: R's default device is 7 inches square
_SIZE = 504


def _call(text):
    """The call an error names, from its text; None, R's call is one of its own code: none is shown."""
    if text is None:
        return PLAIN
    from .parse import parse
    return parse(text)[0]


def _error(message, call_text=None, frames=None):
    e = RError(message, _call(call_text))
    e.frames = frames
    return e


def _under(outer, first, draw):
    """draw(), an R error that names the functions it was raised in as first, ... named as called from outer (R's
    "Calls:" line starts at the function called at top level: plot -> plot.factor -> barplot -> ...)."""
    try:
        return draw()
    except RError as e:
        frames = list(getattr(e, "frames", None) or [])
        if frames[:len(first)] == first:
            e.frames = outer + frames
        raise


def _limits(args, fn, pairs):
    """fn's limits, read in pairs (its argument, the axis an error names) in the order R checks them."""
    out = []
    for name, axis in pairs:
        try:
            out.append(_lim(_arg(args, name), "%s(%s =)" % (fn, name), axis))
        except RError as e:
            raise _error(e.message)
    return out


class Page:
    """The current plot: its window (par("usr")), labels, and what was drawn on it, in order."""

    def __init__(self, usr, xlab, ylab, main, margins=None):
        self.usr, self.xlab, self.ylab, self.main = usr, xlab, ylab, main
        # (the window the plot was drawn in: par(usr =) changes the coordinates of what is drawn next, not where
        # what was drawn already is, nor the axes)
        self.usr0 = usr
        self.log = ""
        self.panel = None
        self.xaxis = self.yaxis = None  # (ticks and labels other than the window's own numbers)
        self.frame = True
        self.items = []
        self.bare = False  # (a page whose plot() failed on its type or style: started, with no axes, box or labels drawn)
        # (par("mai") when the plot started, in inches (bottom, left, top, right): the plot region's margins; and a
        # margin line's height in inches, par("csi") times mex)
        self.margins = margins or (1.02, 0.82, 0.82, 0.42)
        self.line_in = 0.2
        # (when the plot started: the plot region's width and height in inches, par("pin"), and par("cex"), which
        # par(mfrow =) sets and the size of symbols and text is a multiple of: ?points, ?text)
        self.pin = (5.76, 5.16)
        self.cex = 1.0


def _page(sess):
    return getattr(sess, "graphics_page", None)


def _add(sess, page, item):
    """item drawn on the page, in the coordinates of its current par("usr"): moved into the window the page was
    drawn in, when par(usr =) changed them since."""
    if page.usr != page.usr0:
        item = _moved(item, page.usr, page.usr0)
    page.items.append(item)
    sess.graphics_shown = False


def _moved(item, usr, usr0):
    u0, u1, v0, v1 = usr
    U0, U1, V0, V1 = usr0
    px, py = (U1 - U0) / (u1 - u0), (V1 - V0) / (v1 - v0)
    qx, qy = U0 - u0 * px, V0 - v0 * py
    fx = lambda x: None if x is None else x * px + qx
    fy = lambda y: None if y is None else y * py + qy
    kind = item[0]
    if kind == "xy":
        return ("xy", [(fx(x), fy(y)) for x, y in item[1]]) + tuple(item[2:])
    if kind == "line":
        line = item[1]
        if line[0] == "h":
            return ("line", ("h", fy(line[1])), item[2])
        if line[0] == "v":
            return ("line", ("v", fx(line[1])), item[2])
        _, a, b = line
        # (a level line stays level; where the window's width is past a double's range, px is 0 and a sloped line is
        # upright in the drawn window, at the x every point of the new window maps to)
        if b == 0:
            return ("line", ("ab", py * a + qy, 0.0), item[2])
        if px == 0 or not math.isfinite(px):
            return ("line", ("v", qx), item[2])
        return ("line", ("ab", py * (a - b * qx / px) + qy, py * b / px), item[2])
    return _map_annotation(item, fx, fy)


def _map_annotation(item, fx, fy):
    kind = item[0]
    if kind == "text":
        return ("text", [(fx(x), fy(y), s) for x, y, s in item[1]]) + tuple(item[2:])
    if kind == "axis":
        f = fx if item[1] in (1, 3) else fy
        ext = item[4]
        return ("axis", item[1], [f(t) for t in item[2]], item[3], None if ext is None else (f(ext[0]), f(ext[1])))
    if kind == "names":
        f = fx if item[1] in (1, 3) else fy
        return ("names", item[1], [f(t) for t in item[2]], item[3])
    if kind == "segments":
        return ("segments", [(fx(a), fy(b), fx(c), fy(d)) for a, b, c, d in item[1]]) + tuple(item[2:])
    if kind == "rect":
        return ("rect", [(fx(a), fy(b), fx(c), fy(d)) for a, b, c, d in item[1]]) + tuple(item[2:])
    if kind == "polygon":
        return ("polygon", [fx(x) for x in item[1]], [fy(y) for y in item[2]]) + tuple(item[3:])
    return item


def _new_page(sess, page):
    """page becomes the current plot in the next slot of layout(), par(mfrow) or par(mfcol), or the first of a
    new page when the page is full or its layout was just set; a page the host hasn't been shown yet is shown
    first, as R shows each page."""
    p = _open(sess)
    _check_room(sess)
    sess.graphics_void = False
    p["xlog"], p["ylog"] = _lv("x" in page.log), _lv("y" in page.log)
    page.margins = tuple(p["mai"].data)
    page.line_in = _CSI * p["cex"].data[0] * p["mex"].data[0]
    nr, nc, _ = _layout(sess)
    sheet = sess.graphics_sheet
    if sess.graphics_fresh or not sheet or len(sheet) >= _figure_count(sess):
        show_figure(sess)
        sheet = sess.graphics_sheet = []
        sess.graphics_fresh = False
        # (the page keeps the layout it was started with: a later par(mfrow) applies to the next page)
        sess.graphics_sheet_layout = (nr, nc, getattr(sess, "graphics_bycol", False))
    if sess.graphics_panels:
        page.panel = sess.graphics_panels[len(sheet)][2]
    sheet.append(page)
    page.pin = tuple(_geometry(sess, "pin").data)
    page.cex = p["cex"].data[0]
    sess.graphics_page = page
    sess.graphics_shown = False


def _check_room(sess):
    """R's errors for a next plot whose margins leave no room; the plots so far and the next one's place stay
    (R 4.5.3: a layout() panel 0 wide or high has the first message, any other without room, or outer margins of 20
    lines, the second). Nothing can be drawn on the plot before it then, until a next plot starts. Once a drawing
    call has failed on the device (_DEVICE_ERRORS), the message is "invalid graphics state" instead."""
    sheet = sess.graphics_sheet
    i = 0 if sess.graphics_fresh or not sheet or len(sheet) >= _figure_count(sess) else len(sheet)
    x0, x1, y0, y1 = _geometry(sess, "fig", i).data
    thin = x0 == x1 or y0 == y1
    if thin or min(_geometry(sess, "pin", i).data) <= 0:
        sess.graphics_void = _page(sess) is not None or sess.graphics_failed
        raise _error("invalid graphics state" if sess.graphics_failed else
                     "outer margins too large (figure region too small)" if thin else "figure margins too large")


def _started(sess, call=PLAIN, frames=None):
    """The current plot (the device opened first, as R's call opens it), or R's error."""
    _open(sess)
    page = _page(sess)
    if page is None or sess.graphics_void:
        err = RError("invalid graphics state" if sess.graphics_void else "plot.new has not been called yet", call)
        err.frames = frames
        raise err
    return page


# (the errors after which R 4.5.3 reports a next plot without room as "invalid graphics state", until the device is
# closed: 25 errors of drawing calls tried, those of "invalid plot type", lengths that differ, legend()'s and par()'s
# own checks don't count)
_DEVICE_ERRORS = ("plot.new has not been called yet", "invalid graphics state", "need finite '", "invalid 'xlim' value",
                  "invalid 'ylim' value", "Logarithmic axis must", "invalid color name", "invalid axis number",
                  "'at' and 'labels' lengths differ", "no locations are finite", "cannot mix zero-length",
                  "zero-length 'labels'", "invalid hex digit", "numerical color values must")


def _marking(draw):
    """draw, a graphics function, whose error on the open device is remembered there."""
    def run(sess, call, args):
        try:
            return draw(sess, call, args)
        except RError as e:
            if getattr(sess, "graphics_open", False) and str(e.message).startswith(_DEVICE_ERRORS):
                sess.graphics_failed = True
            raise
    run.__name__ = draw.__name__
    return run


def _windowed(sess, window, usr=(-0.04, 1.04, -0.04, 1.04)):
    """window(), the new plot's par("usr"); its error comes after the new page started: the page is blank then, its
    own window 0 to 1 with the 4% margins (none along barplot()'s value axis; R 4.5.3)."""
    try:
        return window()
    except RError:
        page = Page(usr, "", "", None)
        page.bare = True
        _new_page(sess, page)
        raise


def _warn_empty(sess):
    # (R 4.5.3's warnings for the range of no values)
    sess.warn("no non-missing arguments to min; returning Inf", PLAIN)
    sess.warn("no non-missing arguments to max; returning -Inf", PLAIN)


def _shown_names(v, at, what):
    """The names under bars or boxes at the positions at: none for NA; a logical vector's first value decides for
    all, TRUE for the positions themselves, as axis(labels =) (R 4.5.3)."""
    if isinstance(v, RVector) and v.type == "logical":
        return _tick_labels(at) if v.data and v.data[0] else [""] * len(v.data)
    return _strings(v, what, na="")


def show_figure(sess):
    """Show the current page to the host, if it shows figures and the page changed since it was last shown."""
    page = _page(sess)
    if page is None or getattr(sess, "graphics_shown", True) or not getattr(sess, "shows_figures", False):
        return
    sess.graphics_shown = True
    nr, nc, bycol = getattr(sess, "graphics_sheet_layout", None) or _layout(sess)
    _graphics.host_display(_Figure(list(getattr(sess, "graphics_sheet", None) or [page]), nr, nc, bycol))


def end_cell(sess):
    """A notebook cell ended: its page was shown, and the next cell starts with none (as IRkernel's), also when
    showing it failed."""
    try:
        show_figure(sess)
    finally:
        sess.graphics_page = None
        # (and its device: the next cell's graphics call opens a new one, its parameters R's defaults, as IRkernel's)
        sess.graphics_open = False
        sess.graphics_sheet = []


# ------------------------------------------------------------------ arguments

_GRAPHICAL = ("col", "pch", "lwd", "lty", "cex", "bg")


def _arg(args, name, default=MISSING):
    for n, v in args:
        if n == name:
            return v
    return default


def _refuse(args, fn, nulls=()):
    """Refuse what one lookup by name would read wrongly: an argument given twice in ... (R 4.5.3 stops, warns or takes
    the last, by function) and, for `nulls`, NULL, which there isn't the same as not giving it."""
    seen = set()
    for n, v in args:
        if n is None or v is MISSING:
            continue
        if n in seen:
            raise NotSupported("%s() with %s = given twice" % (fn, n))
        seen.add(n)
        if v is NULL and n in nulls:
            raise NotSupported("%s(%s = NULL)" % (fn, n))


def _check_dots(args, own, fn):
    for n, _ in args:
        if n not in own and n not in _GRAPHICAL:
            raise NotSupported("%s(%s =)" % (fn, n) if n else "%s() with more unnamed arguments" % fn)


def _numbers(v, what):
    """A numeric (or logical) vector's values as floats, None for NA."""
    from .factors import is_factor
    if not isinstance(v, RVector) or v.type not in ("logical", "integer", "double") or is_factor(v):
        raise NotSupported("%s of this kind of value" % what)
    return [None if e is None else float(e) for e in v.data]


def _string1(v, what):
    if v is MISSING or v is NULL:
        return None
    if isinstance(v, RVector) and v.type == "character" and len(v.data) == 1 and v.data[0] is not None:
        return v.data[0]
    raise NotSupported("%s other than one string" % what)


def _number1(v, what, default):
    if v is MISSING or v is NULL:
        return default
    if isinstance(v, RVector) and v.type in ("integer", "double") and len(v.data) == 1 and v.data[0] is not None:
        return float(v.data[0])
    raise NotSupported("%s other than one number" % what)


def _lim(v, what, which=None):
    """xlim or ylim as (lo, hi), None when not given; with `which` ("x" or "y"), a missing or infinite end is R's
    plot.window error."""
    if v is MISSING or v is NULL:
        return None
    xs = _numbers(v, what)
    if len(xs) != 2:
        raise NotSupported("%s other than two numbers" % what)
    if any(e is None or e != e or abs(e) == math.inf for e in xs):
        if which is None:
            raise NotSupported("%s other than two finite numbers" % what)
        raise _error("need finite '%slim' values" % which, None,
                     ["plot"])
    return xs[0], xs[1]


# R's palette (?palette: "R4", the default since R 4.0.0), for a number as a colour, as col2rgb(palette()) gives it
_PALETTE = ("#000000", "#DF536B", "#61D04F", "#2297E6", "#28E2E5", "#CD0BBC", "#F5C710", "#9E9E9E")


# colour 0: the background colour (?par, ?col2rgb), which is transparent on R's devices by default: drawn as nothing
_BACKGROUND = "transparent"


def _colour(v, fn, call_text, frames):
    """col as a CSS colour (one for every point), None for R's default (the page's ink), or _BACKGROUND (0)."""
    if v is MISSING or v is NULL:
        return None
    if not isinstance(v, RVector) or len(v.data) != 1 or v.data[0] is None:
        raise NotSupported("%s(col =) other than one colour" % fn)
    c = v.data[0]
    if v.type in ("integer", "double"):
        if c != c or abs(c) == math.inf or c != int(c):
            raise NotSupported("%s(col =) other than a whole number" % fn)
        k = int(c)
        if k < 0:
            raise _error("numerical color values must be >= 0, found %d" % k, call_text, frames)
        # (0 is the background, transparent on R's default device: drawn in it, nothing shows)
        return _BACKGROUND if k == 0 else _PALETTE[(k - 1) % 8]
    if v.type != "character":
        raise NotSupported("%s(col =) of this kind of value" % fn)
    s = c.strip()
    if s.startswith("#") and len(s) in (7, 9) and all(ch in "0123456789abcdefABCDEF" for ch in s[1:]):
        return s
    if s.startswith("#") or s.lower() == "transparent":
        raise NotSupported("%s(col =) of this colour form" % fn)
    if c[:1] in tuple("0123456789"):
        # (a whole number written as a string is that number's colour: colour-number-string)
        # (its length first, without leading zeros: int() refuses 4300 digits, and 2 ** 31 has ten)
        if not (c.isascii() and c.isdigit()) or len(c.lstrip("0")) > 10 or int(c.lstrip("0") or "0") >= 2 ** 31:
            raise NotSupported("%s(col =) of this colour form" % fn)
        return _colour(RVector("double", [float(c)]), fn, call_text, frames)
    hexa = _r_colour(s.lower().replace(" ", ""))
    if hexa is None:
        raise _error("invalid color name '%s'" % c, call_text, frames)
    return hexa


# R's colours: colors()'s 657 names and col2rgb()'s values for them, recorded from the oracle (R 4.5.3); names are read
# as R reads them, without case or spaces (several differ from CSS's: gray, green, purple, maroon)
_R_COLOUR_TABLE = (
    "white:FFFFFF aliceblue:F0F8FF antiquewhite:FAEBD7 antiquewhite1:FFEFDB antiquewhite2:EEDFCC antiquewhite3:CDC0B0 "
    "antiquewhite4:8B8378 aquamarine:7FFFD4 aquamarine1:7FFFD4 aquamarine2:76EEC6 aquamarine3:66CDAA aquamarine4:458B74 "
    "azure:F0FFFF azure1:F0FFFF azure2:E0EEEE azure3:C1CDCD azure4:838B8B beige:F5F5DC bisque:FFE4C4 bisque1:FFE4C4 "
    "bisque2:EED5B7 bisque3:CDB79E bisque4:8B7D6B black:000000 blanchedalmond:FFEBCD blue:0000FF blue1:0000FF "
    "blue2:0000EE blue3:0000CD blue4:00008B blueviolet:8A2BE2 brown:A52A2A brown1:FF4040 brown2:EE3B3B brown3:CD3333 "
    "brown4:8B2323 burlywood:DEB887 burlywood1:FFD39B burlywood2:EEC591 burlywood3:CDAA7D burlywood4:8B7355 "
    "cadetblue:5F9EA0 cadetblue1:98F5FF cadetblue2:8EE5EE cadetblue3:7AC5CD cadetblue4:53868B chartreuse:7FFF00 "
    "chartreuse1:7FFF00 chartreuse2:76EE00 chartreuse3:66CD00 chartreuse4:458B00 chocolate:D2691E chocolate1:FF7F24 "
    "chocolate2:EE7621 chocolate3:CD661D chocolate4:8B4513 coral:FF7F50 coral1:FF7256 coral2:EE6A50 coral3:CD5B45 "
    "coral4:8B3E2F cornflowerblue:6495ED cornsilk:FFF8DC cornsilk1:FFF8DC cornsilk2:EEE8CD cornsilk3:CDC8B1 "
    "cornsilk4:8B8878 cyan:00FFFF cyan1:00FFFF cyan2:00EEEE cyan3:00CDCD cyan4:008B8B darkblue:00008B darkcyan:008B8B "
    "darkgoldenrod:B8860B darkgoldenrod1:FFB90F darkgoldenrod2:EEAD0E darkgoldenrod3:CD950C darkgoldenrod4:8B6508 "
    "darkgray:A9A9A9 darkgreen:006400 darkgrey:A9A9A9 darkkhaki:BDB76B darkmagenta:8B008B darkolivegreen:556B2F "
    "darkolivegreen1:CAFF70 darkolivegreen2:BCEE68 darkolivegreen3:A2CD5A darkolivegreen4:6E8B3D darkorange:FF8C00 "
    "darkorange1:FF7F00 darkorange2:EE7600 darkorange3:CD6600 darkorange4:8B4500 darkorchid:9932CC darkorchid1:BF3EFF "
    "darkorchid2:B23AEE darkorchid3:9A32CD darkorchid4:68228B darkred:8B0000 darksalmon:E9967A darkseagreen:8FBC8F "
    "darkseagreen1:C1FFC1 darkseagreen2:B4EEB4 darkseagreen3:9BCD9B darkseagreen4:698B69 darkslateblue:483D8B "
    "darkslategray:2F4F4F darkslategray1:97FFFF darkslategray2:8DEEEE darkslategray3:79CDCD darkslategray4:528B8B "
    "darkslategrey:2F4F4F darkturquoise:00CED1 darkviolet:9400D3 deeppink:FF1493 deeppink1:FF1493 deeppink2:EE1289 "
    "deeppink3:CD1076 deeppink4:8B0A50 deepskyblue:00BFFF deepskyblue1:00BFFF deepskyblue2:00B2EE deepskyblue3:009ACD "
    "deepskyblue4:00688B dimgray:696969 dimgrey:696969 dodgerblue:1E90FF dodgerblue1:1E90FF dodgerblue2:1C86EE "
    "dodgerblue3:1874CD dodgerblue4:104E8B firebrick:B22222 firebrick1:FF3030 firebrick2:EE2C2C firebrick3:CD2626 "
    "firebrick4:8B1A1A floralwhite:FFFAF0 forestgreen:228B22 gainsboro:DCDCDC ghostwhite:F8F8FF gold:FFD700 "
    "gold1:FFD700 gold2:EEC900 gold3:CDAD00 gold4:8B7500 goldenrod:DAA520 goldenrod1:FFC125 goldenrod2:EEB422 "
    "goldenrod3:CD9B1D goldenrod4:8B6914 gray:BEBEBE gray0:000000 gray1:030303 gray2:050505 gray3:080808 gray4:0A0A0A "
    "gray5:0D0D0D gray6:0F0F0F gray7:121212 gray8:141414 gray9:171717 gray10:1A1A1A gray11:1C1C1C gray12:1F1F1F "
    "gray13:212121 gray14:242424 gray15:262626 gray16:292929 gray17:2B2B2B gray18:2E2E2E gray19:303030 gray20:333333 "
    "gray21:363636 gray22:383838 gray23:3B3B3B gray24:3D3D3D gray25:404040 gray26:424242 gray27:454545 gray28:474747 "
    "gray29:4A4A4A gray30:4D4D4D gray31:4F4F4F gray32:525252 gray33:545454 gray34:575757 gray35:595959 gray36:5C5C5C "
    "gray37:5E5E5E gray38:616161 gray39:636363 gray40:666666 gray41:696969 gray42:6B6B6B gray43:6E6E6E gray44:707070 "
    "gray45:737373 gray46:757575 gray47:787878 gray48:7A7A7A gray49:7D7D7D gray50:7F7F7F gray51:828282 gray52:858585 "
    "gray53:878787 gray54:8A8A8A gray55:8C8C8C gray56:8F8F8F gray57:919191 gray58:949494 gray59:969696 gray60:999999 "
    "gray61:9C9C9C gray62:9E9E9E gray63:A1A1A1 gray64:A3A3A3 gray65:A6A6A6 gray66:A8A8A8 gray67:ABABAB gray68:ADADAD "
    "gray69:B0B0B0 gray70:B3B3B3 gray71:B5B5B5 gray72:B8B8B8 gray73:BABABA gray74:BDBDBD gray75:BFBFBF gray76:C2C2C2 "
    "gray77:C4C4C4 gray78:C7C7C7 gray79:C9C9C9 gray80:CCCCCC gray81:CFCFCF gray82:D1D1D1 gray83:D4D4D4 gray84:D6D6D6 "
    "gray85:D9D9D9 gray86:DBDBDB gray87:DEDEDE gray88:E0E0E0 gray89:E3E3E3 gray90:E5E5E5 gray91:E8E8E8 gray92:EBEBEB "
    "gray93:EDEDED gray94:F0F0F0 gray95:F2F2F2 gray96:F5F5F5 gray97:F7F7F7 gray98:FAFAFA gray99:FCFCFC gray100:FFFFFF "
    "green:00FF00 green1:00FF00 green2:00EE00 green3:00CD00 green4:008B00 greenyellow:ADFF2F grey:BEBEBE grey0:000000 "
    "grey1:030303 grey2:050505 grey3:080808 grey4:0A0A0A grey5:0D0D0D grey6:0F0F0F grey7:121212 grey8:141414 "
    "grey9:171717 grey10:1A1A1A grey11:1C1C1C grey12:1F1F1F grey13:212121 grey14:242424 grey15:262626 grey16:292929 "
    "grey17:2B2B2B grey18:2E2E2E grey19:303030 grey20:333333 grey21:363636 grey22:383838 grey23:3B3B3B grey24:3D3D3D "
    "grey25:404040 grey26:424242 grey27:454545 grey28:474747 grey29:4A4A4A grey30:4D4D4D grey31:4F4F4F grey32:525252 "
    "grey33:545454 grey34:575757 grey35:595959 grey36:5C5C5C grey37:5E5E5E grey38:616161 grey39:636363 grey40:666666 "
    "grey41:696969 grey42:6B6B6B grey43:6E6E6E grey44:707070 grey45:737373 grey46:757575 grey47:787878 grey48:7A7A7A "
    "grey49:7D7D7D grey50:7F7F7F grey51:828282 grey52:858585 grey53:878787 grey54:8A8A8A grey55:8C8C8C grey56:8F8F8F "
    "grey57:919191 grey58:949494 grey59:969696 grey60:999999 grey61:9C9C9C grey62:9E9E9E grey63:A1A1A1 grey64:A3A3A3 "
    "grey65:A6A6A6 grey66:A8A8A8 grey67:ABABAB grey68:ADADAD grey69:B0B0B0 grey70:B3B3B3 grey71:B5B5B5 grey72:B8B8B8 "
    "grey73:BABABA grey74:BDBDBD grey75:BFBFBF grey76:C2C2C2 grey77:C4C4C4 grey78:C7C7C7 grey79:C9C9C9 grey80:CCCCCC "
    "grey81:CFCFCF grey82:D1D1D1 grey83:D4D4D4 grey84:D6D6D6 grey85:D9D9D9 grey86:DBDBDB grey87:DEDEDE grey88:E0E0E0 "
    "grey89:E3E3E3 grey90:E5E5E5 grey91:E8E8E8 grey92:EBEBEB grey93:EDEDED grey94:F0F0F0 grey95:F2F2F2 grey96:F5F5F5 "
    "grey97:F7F7F7 grey98:FAFAFA grey99:FCFCFC grey100:FFFFFF honeydew:F0FFF0 honeydew1:F0FFF0 honeydew2:E0EEE0 "
    "honeydew3:C1CDC1 honeydew4:838B83 hotpink:FF69B4 hotpink1:FF6EB4 hotpink2:EE6AA7 hotpink3:CD6090 hotpink4:8B3A62 "
    "indianred:CD5C5C indianred1:FF6A6A indianred2:EE6363 indianred3:CD5555 indianred4:8B3A3A ivory:FFFFF0 "
    "ivory1:FFFFF0 ivory2:EEEEE0 ivory3:CDCDC1 ivory4:8B8B83 khaki:F0E68C khaki1:FFF68F khaki2:EEE685 khaki3:CDC673 "
    "khaki4:8B864E lavender:E6E6FA lavenderblush:FFF0F5 lavenderblush1:FFF0F5 lavenderblush2:EEE0E5 "
    "lavenderblush3:CDC1C5 lavenderblush4:8B8386 lawngreen:7CFC00 lemonchiffon:FFFACD lemonchiffon1:FFFACD "
    "lemonchiffon2:EEE9BF lemonchiffon3:CDC9A5 lemonchiffon4:8B8970 lightblue:ADD8E6 lightblue1:BFEFFF "
    "lightblue2:B2DFEE lightblue3:9AC0CD lightblue4:68838B lightcoral:F08080 lightcyan:E0FFFF lightcyan1:E0FFFF "
    "lightcyan2:D1EEEE lightcyan3:B4CDCD lightcyan4:7A8B8B lightgoldenrod:EEDD82 lightgoldenrod1:FFEC8B "
    "lightgoldenrod2:EEDC82 lightgoldenrod3:CDBE70 lightgoldenrod4:8B814C lightgoldenrodyellow:FAFAD2 lightgray:D3D3D3 "
    "lightgreen:90EE90 lightgrey:D3D3D3 lightpink:FFB6C1 lightpink1:FFAEB9 lightpink2:EEA2AD lightpink3:CD8C95 "
    "lightpink4:8B5F65 lightsalmon:FFA07A lightsalmon1:FFA07A lightsalmon2:EE9572 lightsalmon3:CD8162 "
    "lightsalmon4:8B5742 lightseagreen:20B2AA lightskyblue:87CEFA lightskyblue1:B0E2FF lightskyblue2:A4D3EE "
    "lightskyblue3:8DB6CD lightskyblue4:607B8B lightslateblue:8470FF lightslategray:778899 lightslategrey:778899 "
    "lightsteelblue:B0C4DE lightsteelblue1:CAE1FF lightsteelblue2:BCD2EE lightsteelblue3:A2B5CD lightsteelblue4:6E7B8B "
    "lightyellow:FFFFE0 lightyellow1:FFFFE0 lightyellow2:EEEED1 lightyellow3:CDCDB4 lightyellow4:8B8B7A "
    "limegreen:32CD32 linen:FAF0E6 magenta:FF00FF magenta1:FF00FF magenta2:EE00EE magenta3:CD00CD magenta4:8B008B "
    "maroon:B03060 maroon1:FF34B3 maroon2:EE30A7 maroon3:CD2990 maroon4:8B1C62 mediumaquamarine:66CDAA "
    "mediumblue:0000CD mediumorchid:BA55D3 mediumorchid1:E066FF mediumorchid2:D15FEE mediumorchid3:B452CD "
    "mediumorchid4:7A378B mediumpurple:9370DB mediumpurple1:AB82FF mediumpurple2:9F79EE mediumpurple3:8968CD "
    "mediumpurple4:5D478B mediumseagreen:3CB371 mediumslateblue:7B68EE mediumspringgreen:00FA9A mediumturquoise:48D1CC "
    "mediumvioletred:C71585 midnightblue:191970 mintcream:F5FFFA mistyrose:FFE4E1 mistyrose1:FFE4E1 mistyrose2:EED5D2 "
    "mistyrose3:CDB7B5 mistyrose4:8B7D7B moccasin:FFE4B5 navajowhite:FFDEAD navajowhite1:FFDEAD navajowhite2:EECFA1 "
    "navajowhite3:CDB38B navajowhite4:8B795E navy:000080 navyblue:000080 oldlace:FDF5E6 olivedrab:6B8E23 "
    "olivedrab1:C0FF3E olivedrab2:B3EE3A olivedrab3:9ACD32 olivedrab4:698B22 orange:FFA500 orange1:FFA500 "
    "orange2:EE9A00 orange3:CD8500 orange4:8B5A00 orangered:FF4500 orangered1:FF4500 orangered2:EE4000 "
    "orangered3:CD3700 orangered4:8B2500 orchid:DA70D6 orchid1:FF83FA orchid2:EE7AE9 orchid3:CD69C9 orchid4:8B4789 "
    "palegoldenrod:EEE8AA palegreen:98FB98 palegreen1:9AFF9A palegreen2:90EE90 palegreen3:7CCD7C palegreen4:548B54 "
    "paleturquoise:AFEEEE paleturquoise1:BBFFFF paleturquoise2:AEEEEE paleturquoise3:96CDCD paleturquoise4:668B8B "
    "palevioletred:DB7093 palevioletred1:FF82AB palevioletred2:EE799F palevioletred3:CD6889 palevioletred4:8B475D "
    "papayawhip:FFEFD5 peachpuff:FFDAB9 peachpuff1:FFDAB9 peachpuff2:EECBAD peachpuff3:CDAF95 peachpuff4:8B7765 "
    "peru:CD853F pink:FFC0CB pink1:FFB5C5 pink2:EEA9B8 pink3:CD919E pink4:8B636C plum:DDA0DD plum1:FFBBFF plum2:EEAEEE "
    "plum3:CD96CD plum4:8B668B powderblue:B0E0E6 purple:A020F0 purple1:9B30FF purple2:912CEE purple3:7D26CD "
    "purple4:551A8B red:FF0000 red1:FF0000 red2:EE0000 red3:CD0000 red4:8B0000 rosybrown:BC8F8F rosybrown1:FFC1C1 "
    "rosybrown2:EEB4B4 rosybrown3:CD9B9B rosybrown4:8B6969 royalblue:4169E1 royalblue1:4876FF royalblue2:436EEE "
    "royalblue3:3A5FCD royalblue4:27408B saddlebrown:8B4513 salmon:FA8072 salmon1:FF8C69 salmon2:EE8262 salmon3:CD7054 "
    "salmon4:8B4C39 sandybrown:F4A460 seagreen:2E8B57 seagreen1:54FF9F seagreen2:4EEE94 seagreen3:43CD80 "
    "seagreen4:2E8B57 seashell:FFF5EE seashell1:FFF5EE seashell2:EEE5DE seashell3:CDC5BF seashell4:8B8682 sienna:A0522D "
    "sienna1:FF8247 sienna2:EE7942 sienna3:CD6839 sienna4:8B4726 skyblue:87CEEB skyblue1:87CEFF skyblue2:7EC0EE "
    "skyblue3:6CA6CD skyblue4:4A708B slateblue:6A5ACD slateblue1:836FFF slateblue2:7A67EE slateblue3:6959CD "
    "slateblue4:473C8B slategray:708090 slategray1:C6E2FF slategray2:B9D3EE slategray3:9FB6CD slategray4:6C7B8B "
    "slategrey:708090 snow:FFFAFA snow1:FFFAFA snow2:EEE9E9 snow3:CDC9C9 snow4:8B8989 springgreen:00FF7F "
    "springgreen1:00FF7F springgreen2:00EE76 springgreen3:00CD66 springgreen4:008B45 steelblue:4682B4 steelblue1:63B8FF "
    "steelblue2:5CACEE steelblue3:4F94CD steelblue4:36648B tan:D2B48C tan1:FFA54F tan2:EE9A49 tan3:CD853F tan4:8B5A2B "
    "thistle:D8BFD8 thistle1:FFE1FF thistle2:EED2EE thistle3:CDB5CD thistle4:8B7B8B tomato:FF6347 tomato1:FF6347 "
    "tomato2:EE5C42 tomato3:CD4F39 tomato4:8B3626 turquoise:40E0D0 turquoise1:00F5FF turquoise2:00E5EE "
    "turquoise3:00C5CD turquoise4:00868B violet:EE82EE violetred:D02090 violetred1:FF3E96 violetred2:EE3A8C "
    "violetred3:CD3278 violetred4:8B2252 wheat:F5DEB3 wheat1:FFE7BA wheat2:EED8AE wheat3:CDBA96 wheat4:8B7E66 "
    "whitesmoke:F5F5F5 yellow:FFFF00 yellow1:FFFF00 yellow2:EEEE00 yellow3:CDCD00 yellow4:8B8B00 yellowgreen:9ACD32")
_R_COLOURS = None


def _r_colour(name):
    """R's colour of that name as #RRGGBB, or None when R has no such name."""
    global _R_COLOURS
    if _R_COLOURS is None:
        _R_COLOURS = {k: "#" + v for k, v in (e.split(":") for e in _R_COLOUR_TABLE.split())}
    return _R_COLOURS.get(name)


_PCH = frozenset((0, 1, 2, 3, 4, 5, 6, 15, 16, 17, 18, 19, 20))    # the symbols taken (?points)


def _stroke(lwd):
    """The width, in pixels, that a line of width lwd is drawn with.

    One pixel for each unit is our own choice (?par leaves the unit to the device). A width under 0.01 is drawn as
    0.01: R 4.5.3's svg() writes the same width for lwd = 0, 0.005, 0.0099 and 0.01, and a larger one for 0.0101."""
    return max(lwd, 0.01)


# Each symbol's marker in lib/_graphics.py, and how far it reaches from its centre (a circle's radius, half a square's
# side, a triangle's or diamond's tip) in points, with cex = 10 and text of 12 points: measured in the file R 4.5.3's
# pdf() writes. The reach is proportional to cex and to the text's size, whatever lwd is. 20 is 2/3 of 19 (?points).
_SYMBOLS = {
    0: ("s", 27.0), 1: ("o", 27.0), 2: ("^", 41.99), 3: ("+", 38.18), 4: ("x", 27.0), 5: ("D", 38.18), 6: ("v", 41.99),
    15: ("s", 27.0), 16: ("o", 27.0), 17: ("^", 41.99), 18: ("D", 27.0), 19: ("o", 27.0), 20: ("o", 18.0),
    21: ("o", 27.0), 22: ("s", 23.93), 23: ("D", 33.84), 24: ("^", 41.99), 25: ("v", 41.99),
}
# (the renderer draws the tips of these at 1.2 times the size it is given)
_TIPPED = frozenset("^vD")


def _symbol(pch, cex, lwd, ink, bg):
    """G.Points' arguments for symbol pch: marker, size, color (its face), marker_edge and marker_edge_width.

    ?points: 15 to 18 have no border, 19 and 20 are solid with one, 21 to 25 have a border in col and are filled with
    bg. 0 to 6 are outlines. Without bg, or with bg = NA, 21 to 25 aren't filled (R 4.5.3's pdf())."""
    marker, reach = _SYMBOLS[pch]
    size = reach / 120 * _TEXT_PX * cex
    out = {"marker": marker, "size": size / 1.2 if marker in _TIPPED else size}
    if 15 <= pch <= 20:
        out["color"] = ink
    else:
        out["color"] = (bg if pch in _FILL_PCH else None) or "none"
    if not 15 <= pch <= 18:
        out.update(marker_edge=ink, marker_edge_width=_stroke(lwd))
    return out


def _pch(v, fn):
    if v is MISSING or v is NULL:
        return 1
    if isinstance(v, RVector) and v.type in ("integer", "double") and len(v.data) == 1 and v.data[0] in _PCH:
        return int(v.data[0])
    raise NotSupported("%s(pch =) other than one of %s" % (fn, ", ".join(str(k) for k in sorted(_PCH))))


def _style(args, fn, call_text, frames):
    cex = _number1(_arg(args, "cex"), "%s(cex =)" % fn, 1.0)
    lwd = _number1(_arg(args, "lwd"), "%s(lwd =)" % fn, 1.0)
    # (cex 0 draws no symbol, lwd 0 the thinnest line, _stroke; a symbol past a million pixels across is refused, never
    # drawn with an infinite radius)
    if not (cex == cex and 0 <= cex <= 1e5):
        raise NotSupported("%s(cex =) other than a number from 0 to 1e5" % fn)
    if not (lwd == lwd and 0 <= lwd < 1e5):
        raise NotSupported("%s(lwd =) other than a number from 0 to 1e5" % fn)
    if _arg(args, "bg") is not MISSING or _arg(args, "lty") is not MISSING:
        raise NotSupported("%s(bg =, lty =)" % fn)
    return {"col": _colour(_arg(args, "col"), fn, call_text, frames), "pch": _pch(_arg(args, "pch"), fn),
            "lwd": lwd, "cex": cex}


def _xy(sess, call, args, fn, call_text, frames):
    """(xs, ys, whether y was given) for plot(x, y), points(x, y) and lines(x, y): y missing means x against its
    index; x alone may also be a list of x and y, a data frame or matrix of two columns."""
    xs, ys, has_y, _ = _xy_labelled(call, args, fn, call_text, frames)
    return xs, ys, has_y


def _columns(x, fn, where):
    """x's two coordinates and their labels (as R 4.5.3 prints them), when x alone holds
    both: a list with x and y (labels "<x>$x" and "<x>$y"), a data frame of two columns (their names) or a matrix
    of two (labels "<x>[,1]" and "<x>[,2]"); None for a plain vector."""
    # (labels: (xlab, ylab, whether each is a suffix to x's expression))
    if isinstance(x, RList):
        names = list(x.attrs["names"].data) if x.attrs and "names" in x.attrs else []
        from .frames import is_df
        if is_df(x):
            if len(x.data) != 2:
                raise NotSupported("%s() of a data frame of other than two columns" % fn)
            if None in names[:2]:
                raise NotSupported("%s() of a data frame with an NA column name" % fn)
            return (_numbers(x.data[0], "%s(x =)" % fn), _numbers(x.data[1], "%s(x =)" % fn), (names[0], names[1], False))
        if x.attrs and set(x.attrs) - {"names"}:
            raise NotSupported("%s(x =) of this kind of value" % fn)
        if "x" in names and "y" in names:
            return (_coords(x.data[names.index("x")], fn), _coords(x.data[names.index("y")], fn), ("$x", "$y", True))
        call_text, frames = _XY_COORDS.get(fn, (where, [fn]))
        raise _error("'x' is a list, but does not have components 'x' and 'y'", call_text, frames)
    if isinstance(x, RVector) and x.attrs and "dim" in x.attrs:
        dim = x.attrs["dim"].data
        if len(dim) != 2 or set(x.attrs) - {"dim", "dimnames"} or x.type not in ("logical", "integer", "double"):
            raise NotSupported("%s(x =) of this kind of array" % fn)
        n, k = dim
        if k == 1:
            # (one column: a vector, against its index)
            return None
        # (two or more columns: the first two, labelled by their column names, else "<x>[,1]" and "<x>[,2]",
        # R 4.5.3)
        vals = _numbers(RVector(x.type, x.data), "%s(x =)" % fn)
        dn = x.attrs.get("dimnames")
        cn = dn.data[1] if isinstance(dn, RList) and len(dn.data) == 2 else NULL
        if isinstance(cn, RVector) and cn.type == "character" and len(cn.data) >= 2:
            # (an NA name (None) is refused only where it would label an axis, in plot(): an xlab or ylab given
            # instead is drawn)
            return vals[:n], vals[n:2 * n], (cn.data[0], cn.data[1], False)
        return vals[:n], vals[n:2 * n], ("[,1]", "[,2]", True)
    return None


def _coords(v, fn):
    """A list's x or y component as numbers: strings read as numbers (as as.numeric()), a
    string that isn't a number refused (R's coercion warning isn't modelled)."""
    if isinstance(v, RVector) and v.type == "character" and not v.attrs:
        out = []
        for e in v.data:
            if e is None:
                out.append(None)
                continue
            try:
                if "_" in e:
                    raise ValueError(e)  # (Python's 1_000 isn't R's number)
                out.append(float(e.strip()))
            except ValueError:
                raise NotSupported("%s() of strings that aren't numbers" % fn)
        return out
    return _numbers(v, "%s(x =)" % fn)


# (the "Calls:" line when x has no two coordinates: it ends at the method of the call the program made, design/rill.md)
_XY_COORDS = {
    "plot": (None, ["plot", "plot.default"]),
    "lines": (None, ["lines", "lines.default"]),
    "points": (None, ["points", "points.default"]),
    "text": (None, ["text", "text.default"]),
    "polygon": (None, ["polygon"]),
}


def _xy_labelled(call, args, fn, call_text, frames, recycle=False):
    """_xy, and the labels R 4.5.3 gives x alone holding both coordinates (None otherwise): (xlab, ylab, whether
    each is a suffix to x's expression); with recycle (text's), coordinates of different lengths recycled."""
    x, y = _arg(args, "x"), _arg(args, "y")
    if x is MISSING:
        raise NotSupported("%s() without x" % fn)
    if y is MISSING or y is NULL:
        cols = _columns(x, fn, None)
        if cols is not None:
            xs, ys, labels = cols
            if len(xs) != len(ys):
                if recycle:
                    xs, ys = _recycled(xs, ys)
                else:
                    where, stack = _XY_COORDS.get(fn, (None, frames))
                    raise _error("'x' and 'y' lengths differ", where, stack)
            return xs, ys, True, labels
    xs = _numbers(x, "%s(x =)" % fn)
    if y is MISSING or y is NULL:
        return [float(i) for i in range(1, len(xs) + 1)], xs, False, None
    ys = _numbers(y, "%s(y =)" % fn)
    if len(xs) != len(ys) and recycle:
        xs, ys = _recycled(xs, ys)
    if len(xs) != len(ys):
        if fn == "plot":
            raise _error("'x' and 'y' lengths differ", None,
                         ["plot", "plot.default"])
        raise _error("'x' and 'y' lengths differ", None, frames)
    return xs, ys, True, None


def _recycled(xs, ys):
    if not xs or not ys:
        raise NotSupported("text() of an empty coordinate with another not")
    n = max(len(xs), len(ys))
    return [xs[i % len(xs)] for i in range(n)], [ys[i % len(ys)] for i in range(n)]


def _expression(call, formal, sig):
    """The expression the call gave for `formal`, or None (passed through ..., or not given)."""
    plan = match(call, sig, None)
    if plan is None:
        return None
    for j, f in enumerate(plan):
        if f == formal:
            e = call.args[j][1]
            return None if isinstance(e, Sym) and e.name == "..." else e
    return None


def _label(call, formal, sig):
    from .eval import _Literal, _Promise
    e = _expression(call, formal, sig)
    if isinstance(e, _Promise):
        # (passed on through a wrapper's ...: the wrapper's caller's expression, R 4.5.3)
        e = e.expr
    if isinstance(e, _Literal):
        e = e.value
    if e is None:
        raise NotSupported("plot() of arguments passed through ... without xlab and ylab")
    return _deparsed(e)


def _deparsed(e):
    """The label R makes of an expression or a value."""
    if isinstance(e, RVector) and not e.attrs and len(e.data) > 1 and None not in e.data:
        # (do.call(plot, list(x, y)): the value itself is the label)
        k = e.data
        if e.type == "integer" and abs(k[1] - k[0]) == 1 and all(b - a == k[1] - k[0] for a, b in zip(k, k[1:])):
            return "%d:%d" % (k[0], k[-1])  # (upwards or downwards: 1:3, 4:1)
        text = "c(%s)" % ", ".join(fmt.deparse(RVector(e.type, [v])) for v in k)
        # (450 is our own margin below 500, deparse1's width.cutoff in ?deparse, where R starts to break lines)
        if len(text) > 450:
            raise NotSupported("plot() of a long value without xlab and ylab")  # (R breaks its deparse into lines)
        return text
    # (the argument's expression, as ?plot.default's labels are: a name without backticks, and a deparse of more than one
    #  line joined by spaces, at a width cutoff of 500)
    if isinstance(e, Sym):
        return e.name
    if fmt.warning_call(e) is None:
        raise NotSupported("plot() of a value without xlab and ylab")
    return " ".join(fmt.deparse_lines(e, cutoff=500))


def _type(args, default, fn, call_text, frames):
    t = _string1(_arg(args, "type"), "%s(type =)" % fn)
    if t is None:
        t = default
    if t == "":
        raise _error("invalid plot type", call_text, frames)
    if t not in ("p", "l", "b", "o", "n"):
        if t in ("h", "s", "S", "c"):
            raise NotSupported("%s(type = \"%s\")" % (fn, t))
        if len(t) > 1:
            raise NotSupported("%s(type =) of more than one letter" % fn)
        raise _error("invalid plot type '%s'" % t, call_text, frames)
    return t


def _window(lo_hi, values, which):
    """par("usr") along one axis: the limits given, or the finite values' range, extended by 4% at each end."""
    if lo_hi is None:
        finite = [v for v in values if v is not None and v == v and abs(v) != float("inf")]
        if not finite:
            # (R's error comes with min()'s and max()'s warnings: refused until they are modelled)
            raise NotSupported("plot() without finite %s values" % which)
        lo, hi = min(finite), max(finite)
    else:
        lo, hi = lo_hi
    if lo == hi:
        # (a single value: R widens the window around it by 40% of the value, or to -1 .. 1 around 0 (R 4.5.3: plot(rep(5, 3))'s
        # y window is 2.84 .. 7.16, plot(rep(0, 3))'s -1.08 .. 1.08))
        d = 0.4 * abs(lo) if lo != 0 else 1.0
        lo, hi = lo - d, hi + d
    if lo > hi:
        raise NotSupported("plot() with a reversed %slim" % which)
    d = (hi - lo) * 0.04
    lo, hi = lo - d, hi + d
    span = hi - lo
    if not math.isfinite(span):
        # (the renderer places x at (x - lo) / span of the page, which a span past the largest double doesn't
        # have. R 4.5.3's window for 0 .. 1.6e308: graphics/test_10 wide-range)
        raise NotSupported("plot() of a %s range this wide" % which)
    if span < 2e-12 * max(1.0, abs(lo), abs(hi)):
        # (the renderer widens a span below 1e-12 of max(1, |lo|): refused, never drawn wider than R's)
        raise NotSupported("plot() of a %s range this narrow" % which)
    return lo, hi


# ------------------------------------------------------------------ the builtins

_TITLE_STYLE = ("col.main", "col.sub", "col.lab", "font.main", "cex.main")


_LOGS = ("", "x", "y", "xy", "yx")


def _log_axes(args, fn):
    if _arg(args, "log") is NULL:
        raise NotSupported(fn + "(log = NULL)")
    log = _string1(_arg(args, "log"), fn + "(log =)") or ""
    if fn == "plot" and len(log) == 1:
        # (one letter that is neither is an error once the page is there, R 4.5.3 for "z" and "q": _new_plot)
        return log
    if log not in _LOGS:
        raise NotSupported("%s(log =) other than x, y or xy" % fn)
    return log


def _logged(values, axis, log, sess=None):
    if axis not in log:
        return values
    if sess is not None:
        n = sum(1 for v in values if v is not None and v <= 0)
        if n:
            sess.warn("%d %s value%s <= 0 omitted from logarithmic plot" % (n, axis, "" if n == 1 else "s"),
                      None)
    return [math.log10(v) if v is not None and v > 0 and math.isfinite(v) else None for v in values]


def _no_range(args, axis, values):
    """Whether an axis has neither limits nor a finite value to take them from."""
    return _arg(args, axis + "lim") in (MISSING, NULL) and not any(v is not None and math.isfinite(v) for v in values)


def _check_limits(args):
    """The error for limits that aren't two numbers: 1 or 3 values, none, or strings; ylim's before the one for an xlim
    that isn't finite, a bad log or a title's bad colour (graphics/test_14 limits-not-two, window-which-error)."""
    for axis in ("x", "y"):
        v = _arg(args, axis + "lim")
        if isinstance(v, RVector) and (len(v.data) != 2 or v.type == "character"):
            if v.attrs and "class" in v.attrs:
                raise NotSupported("%slim = with a class" % axis)
            raise _error("invalid '%slim' value" % axis)


def _plot_window(sess, args, xs, ys, log, fn, warned=False):
    """The new plot's par("usr"). warned: the warnings for an axis without a range were given already."""
    usr = ()
    empty = [axis for axis, values in (("x", xs), ("y", ys)) if _no_range(args, axis, values)]
    for _ in empty:
        if not warned:
            _warn_empty(sess)  # (for both axes before the first one's error, R 4.5.3)
    for axis, values in (("x", xs), ("y", ys)):
        limits = _lim(_arg(args, axis + "lim"), "%s(%slim =)" % (fn, axis), axis)
        if axis in log and limits is not None:
            if min(limits) < 0:
                raise _error("Logarithmic axis must have positive limits")
            if min(limits) == 0:
                raise NotSupported("%s() with zero logarithmic limits" % fn)
            limits = _logged(limits, axis, log)
        if axis in empty:
            raise _error("need finite '%slim' values" % axis)
        bounds = _window(limits, values, axis)
        # (.Machine$double.xmin and double.xmax, ?.Machine)
        if axis in log and (bounds[0] < math.log10(2.2250738585072014e-308)
                            or bounds[1] >= math.log10(1.7976931348623157e308)):
            raise NotSupported(fn + "() with logarithmic limits outside the normal double range")
        usr += bounds
    return usr


def _decades(lo, hi):
    # R 4.5.3 axTicks and par("xaxp"): prefer whole decades inside the window. A window
    # spanning a decade but enclosing only one power of ten uses the nearest powers.
    a, b = math.ceil(lo), math.floor(hi)
    if a >= b and hi - lo >= 1:
        a, b = round(lo), round(hi)
    return a, b


def _axis_values(lo, hi, logged, value=False):
    """Tick positions are in the window's units, labels in the original data units. value: axis()'s own value, which
    goes down to par("xaxp")'s first power of ten, below the window too (R 4.5.3: 1 2 5 10 20 50 for 3 .. 50)."""
    if not logged:
        ticks = _drawn_ticks(lo, hi)
        return ticks, ticks
    a, b = _decades(lo, hi)
    if a >= b:
        values = _drawn_ticks(10.0 ** lo, 10.0 ** hi)
        values = [v for v in values if v > 0]
    else:
        # (R 4.5.3 axTicks(1) for xlim = c(1, 10^e): 1, 2, 5 in each decade for e = 2, 1 and 5 for e = 3, powers of ten
        # from e = 4; every 2nd power for e = 10, 11, 12, 14, 3rd for 15 and 16, 4th for 20, 5th for 25, 6th for 30, 10th for 50)
        step = max(1, (b - a) // 5)
        multiples = (1, 2, 5) if b - a < 3 else (1, 5) if b - a == 3 else (1,)
        values = [m * 10.0 ** k for k in range(a - 1, b + 1) for m in multiples
                  if (k - a) % step == 0 and (min(lo, a) if value else lo) <= k + math.log10(m) <= hi]
    return [math.log10(v) for v in values], values


def _plot_sig():
    from .base import PLOT_DEFAULT
    return PLOT_DEFAULT


def _read(sess, args, *names):
    """Evaluate the arguments in names, one after the other, where they stand in args, a list of (name, value) pairs, an
    argument not evaluated yet being a LazyArg. Returns args."""
    from .eval import force_arg
    for name in names:
        for i, (n, v) in enumerate(args):
            if n == name:
                args[i] = (n, force_arg(sess, v))
    return args


def _read_given(sess, args, names):
    """The same in the order of args: the arguments of the call that stand in names, as the call has them."""
    return _read(sess, args, *[n for n, _ in args if n in names])


def _plot_args(sess, call, args, method, sig, lazy=False):
    """args, matched by R's generic plot(x, y, ...), matched again to the method's formals, as the method R
    dispatches to matches them: its errors under plot.default's call (R 4.5.3, plot(1:3, pan = 1) is "Error in
    plot.default(1:3, pan = 1) : argument 2 matches multiple formal arguments", Calls: plot). lazy: they are left for the method to evaluate."""
    from .args import check_required
    from .eval import force_arg
    probe = Lang(sym(method), list(args))
    try:
        plan = match(probe, sig, method)
        check_required(probe, sig, plan)
    except RError as err:
        if err.call is probe:
            err.call = Lang(sym(method), list(call.args))
            err.frames = ["plot"]
        raise
    # Only force the other arguments after matching. A formula's subset needs the data frame first.
    out = [(formal if formal is not None else name, v) for (name, v), formal in zip(args, plan)]
    _refuse(out, "plot")
    for name, v in out:
        if name in ("panel.first", "panel.last") and v is not MISSING:
            raise NotSupported("plot(%s =)" % name)
    if method == "plot.formula":
        out = [(name, force_arg(sess, v) if name == "data" else v) for name, v in out]
        _refuse([(name, v) for name, v in out if name in ("subset", "xlab", "ylab")], "plot")
        if any(name == "y" for name, _ in out):
            raise NotSupported("plot() of a formula and y =")
        # (every argument but ylab, plot.formula's own, is evaluated with the data's columns first; ylab last,
        # R 4.5.3: plot(y ~ x, d, ylim = range(y)) is d$y's range)
        out.sort(key=lambda a: a[0] == "ylab")
        return _box_dots(sess, call, out, {name for name, _ in out} - {"ylab", None}, "plot")
    return out if lazy else [(name, force_arg(sess, v)) for name, v in out]


def _refuse_own(sess, generic, x):
    """Refuse plot(x), lines(x) or points(x) where the program defines the method R would call for x's class or kind,
    plot.data.frame, plot.function or lines.numeric."""
    from .dispatch import refuse_own_default, refuse_own_method
    from .values import RBuiltin, RClosure
    cls = getattr(x, "attrs", None) and x.attrs.get("class")
    if isinstance(x, (RClosure, RBuiltin)) and not cls:
        cls = _cv("function")
    if x is MISSING:
        return
    if generic == "plot" and cls and set(cls.data) & {"function", "data.frame", "factor", "table", "formula"}:
        # (R 4.5.3 has its own methods for these, which come before a plot.default of the program's)
        refuse_own_method(sess, generic, cls.data)
    else:
        refuse_own_default(sess, generic, x)


def _refuse_own_inside(sess, generic, x):
    """The same for the call of plot() or lines() that R makes itself within curve(), matplot(), qqnorm() or plot() of a
    formula, table or data frame: it finds a plot.numeric of the program's, not one defined in the calling function, and
    not its plot.default (R 4.5.3)."""
    from .dispatch import refuse_own_method
    if isinstance(x, RVector):
        refuse_own_method(sess, generic, [x.type] + ["numeric"] * (x.type in ("integer", "double")), True)


def plot(sess, call, args):
    """Dispatch on x before forcing the other arguments of plot(x, y, ...)."""
    from .formula import is_formula
    x = _arg(args, "x")
    if x is MISSING:
        args = _formula_method_args(sess, call, args, "plot")
        x = _arg(args, "x")
    _refuse_own(sess, "plot", x)
    if is_formula(x) or has_class(x, "factor") or has_class(x, "table"):
        from . import plots
    if is_formula(x):
        sig = Closure("x", "data", DOTS, "subset", "ylab", "ask")
        return plots._plot_formula(sess, call, _plot_args(sess, call, args, "plot.formula", sig))
    if has_class(x, "factor"):
        sig = Closure("x", "y", "legend.text", DOTS)
        return plots._plot_factor(sess, call, _plot_args(sess, call, args, "plot.factor", sig))
    if has_class(x, "table"):
        sig = Closure("x", "type", "ylim", "lwd", "xlab", "ylab", "frame.plot", DOTS)
        return plots._plot_table(sess, call, _plot_args(sess, call, args, "plot.table", sig, True))
    cls = getattr(x, "attrs", None) and x.attrs.get("class")
    if cls is not None and not set(cls.data) <= {"Date", "difftime", "AsIs", "data.frame"}:
        raise NotSupported('plot() of an object of class "%s"' % cls.data[0])
    return _plot_default(sess, call, _plot_args(sess, call, args, "plot.default", _plot_sig(), True))


def _plot_default(sess, call, args, table=None):
    """plot(x, y, ...): the points or lines on a new page. table: plot() of a table, its names under the axis, their
    places, and whether there is a box; its "h" is drawn too."""
    frames = ["plot", "plot.default"]
    from .values import RClosure, RBuiltin
    args = list(args)
    x = _arg(args, "x")
    if isinstance(x, (RClosure, RBuiltin)):
        return _plot_function(sess, call, args, x)
    from .frames import is_df
    _refuse_own_inside(sess, "plot", x.data[0] if is_df(x) and x.data else x)
    own = ("x", "y", "type", "xlim", "ylim", "main", "sub", "xlab", "ylab", "log")
    _check_dots(args, own + _TITLE_STYLE, "plot")
    # (R evaluates an argument when it comes to it: x, y, log, xlab, ylab, then those of _new_plot, whatever the call's
    # order; one after an error is never evaluated. graphics/test_14 plot-order and plot-order-stops)
    _read(sess, args, "y")
    for n in ("x", "y"):
        if has_class(_arg(args, n), "Date") or has_class(_arg(args, n), "difftime"):
            # (R 4.5.3 labels a Date axis with calendar dates, and its plot method for difftime isn't fitted)
            raise NotSupported("plot() of dates or time differences")
    xs, ys, has_y, labels = _xy_labelled(call, args, "plot", None, frames)
    _read(sess, args, "log")
    log = _log_axes(args, "plot")
    good = log if log in _LOGS else ""
    xs, ys = _logged(xs, "x", good, sess), _logged(ys, "y", good, sess)
    sig = _plot_sig()
    _read(sess, args, "xlab", "ylab")
    xlab, ylab = _string1(_arg(args, "xlab"), "plot(xlab =)"), _string1(_arg(args, "ylab"), "plot(ylab =)")
    if labels is not None:
        # (x alone held both: a data frame's column names, else x's expression with $x and $y, or [,1] and [,2])
        xl, yl, suffix = labels
        if suffix:
            base = _label(call, "x", sig)
            xl, yl = base + xl, base + yl
        if (xlab is None and xl is None) or (ylab is None and yl is None):
            raise NotSupported("plot() of a matrix with an NA column name")
        xlab = xl if xlab is None else xlab
        ylab = yl if ylab is None else ylab
    if xlab is None:
        xlab = _label(call, "x", sig) if has_y else "Index"
    if ylab is None:
        ylab = _label(call, "y" if has_y else "x", sig)
    _new_plot(sess, args, xs, ys, log, xlab, ylab, "plot", "p", frames, table)
    sess.visible = False
    return NULL


def _title_checks(sess, args, fn, frames):
    """R 4.5.3's errors for the titles' colours, sizes and fonts, given for a title that isn't drawn too. The first bad one in
    the call is named (graphics/test_14 title-style-first-in-call); they come after limits that aren't two numbers and
    before two that aren't finite (title-colour-or-limits). NULL is not giving it."""
    for name, v in args:
        if name not in _TITLE_STYLE or v is NULL or v is MISSING:
            continue
        if isinstance(v, (RVector, RList)) and len(v.data) != 1:
            raise _error('graphical parameter "%s" has the wrong length' % name, None, frames)
        if name.startswith("col."):
            _colour(v, fn, None, frames)
            continue
        if not isinstance(v, RVector) or v.type not in ("integer", "double", "logical", "character"):
            raise NotSupported("%s(%s =) of this kind of value" % (fn, name))
        k, cex = v.data[0], name.startswith("cex.")
        if isinstance(k, str):
            if any(c.isdigit() for c in k) or k.strip().lower().lstrip("+-") in ("inf", "infinity", "nan") or k != "" == k.strip():
                raise NotSupported('%s(%s = "%s")' % (fn, name, k))  # (R takes "1" as 1)
            if k:
                sess.warn("NAs introduced by coercion", PLAIN)  # (for "a" and "TRUE", not for "", R 4.5.3)
            k = None
        elif k is not None and not cex and abs(k) >= 2147483648:
            sess.warn("NAs introduced by coercion to integer range", PLAIN)  # (2147483648 and -2147483648, R 4.5.3)
            k = None
        # (a size is any number above 0, 1e-300 and 1e10 too; a font is cut to a whole number, 1.7 to 1 and 0.9999999 to a bad
        # 0, and 2147483647 is the largest: title-sizes, title-fonts)
        if k is None or k != k or k == math.inf or (k <= 0 if cex else k < 1):
            raise _error('invalid value specified for graphical parameter "%s"' % name, None, frames)


def _new_plot(sess, args, xs, ys, log, xlab, ylab, fn, default_type, frames, table=None):
    """A new page with one series, plot()'s and curve()'s. args: the arguments still to evaluate, in the order R 4.5.3
    does it: xlim, ylim; the new page; the titles' colours and sizes as the call has them; type; pch, col, cex, lwd;
    main, sub (graphics/test_14 plot-order, curve-order, plot-table-order).

    What an error leaves (R 4.5.3's par("usr") and pdf(), graphics/test_14 plot-order-stops): up to ylim the plot before;
    in the titles' arguments or the window a blank page of the window 0 to 1; from type to lwd a blank page of the new
    window; in main or sub the plot with its axes and box, and no titles."""
    for axis, values in (("x", xs), ("y", ys)):
        _read(sess, args, axis + "lim")
        if _no_range(args, axis, values):
            _warn_empty(sess)
    _open(sess)
    # (a page without room is an error before anything of it is evaluated: test_14 plot-order-no-room)
    _check_room(sess)

    def window():
        _read_given(sess, args, _TITLE_STYLE)
        _check_limits(args)
        if log not in _LOGS:
            raise _error('invalid "log=%s" specification' % log)
        _title_checks(sess, args, fn, frames)
        return _plot_window(sess, args, xs, ys, log, fn, True)

    page = Page(_windowed(sess, window), xlab, ylab, None)
    page.log = log
    spikes = False
    try:
        _read(sess, args, "type")
        t = _arg(args, "type")
        if table is not None and t is NULL:
            raise NotSupported("plot(type = NULL) of a table")
        spikes = table is not None and (t is MISSING or isinstance(t, RVector) and t.type == "character" and t.data == ["h"])
        t = "h" if spikes else _type(args, default_type, fn, None, frames)
        style = _style(_read(sess, args, "pch", "col", "cex", "lwd"), fn, None, frames)
    except RError:
        page.bare = True
        _new_page(sess, page)
        raise
    shown = []
    if t != "n" and _arg(args, "col") is not NULL:
        # (col = NULL draws nothing, in curve() and for a table's spikes too: R 4.5.3's pdf())
        shown = [("segments", [(a, 0, a, b) for a, b in zip(xs, ys)], style["col"], 0, style["lwd"], 0.0, 0.0) if spikes
                 else ("xy", list(zip(xs, ys)), t, style)]
    if table is not None:
        page.frame = table[2]
    try:
        _read(sess, args, "main", "sub")
    except RError:
        page.xlab = page.ylab = ""
        page.items.extend(shown)
        if table is not None:
            page.xaxis = [], []
        _new_page(sess, page)
        raise
    page.main = _string1(_arg(args, "main"), "%s(main =)" % fn)
    _plot_titles(page, args, fn)
    _new_page(sess, page)
    page.items.extend(shown)
    if table is not None:
        page.xaxis = table[:2]


def _low_level(sess, call, args, fn, default_type):
    """points() and lines(). R 4.5.3 evaluates x, type and then y, and a bad type or lengths that differ are errors
    before a device is opened; then, on the device, pch, col, cex and lwd, before it looks for a plot (graphics/test_14
    points-order, points-opens-device)."""
    frames = [fn, fn + ".default"]
    args = list(args)
    _refuse_own(sess, fn, _arg(args, "x"))
    _check_dots(args, ("x", "y", "type"), fn)
    t = _type(_read(sess, args, "type"), default_type, fn, None, frames)
    xs, ys, _ = _xy(sess, call, _read(sess, args, "y"), fn, None, frames)
    _open(sess)
    _read(sess, args, "pch", "col", "cex", "lwd")
    page = _started(sess, frames=frames)
    style = _style(args, fn, None, frames)
    if t != "n" and _arg(args, "col") is not NULL:
        pairs = zip(_logged(xs, "x", page.log), _logged(ys, "y", page.log))
        _add(sess, page, ("xy", list(pairs), t, style))
    sess.visible = False
    return NULL


def lines(sess, call, args):
    """lines(x, y, ...): a line through the points, on the current plot."""
    return _low_level(sess, call, args, "lines", "l")


def abline(sess, call, args, dashed=False):
    """abline(a, b, h, v, reg, coef, ...): straight lines on the current plot; a may be a fitted lm (its intercept
    and slope)."""
    frames = ["abline"]
    where = None
    _check_dots(args, ("a", "b", "h", "v", "reg", "coef"), "abline")
    for n in ("reg", "coef", "untf"):
        if _arg(args, n) is not MISSING:
            raise NotSupported("abline(%s =)" % n)
    page = _started(sess, frames=frames)
    style = _style(args, "abline", where, frames)
    if dashed:
        style["dash"] = "%g,%g" % (3 * style["lwd"], 5 * style["lwd"])
    a, b = _arg(args, "a"), _arg(args, "b")
    lines = []
    if isinstance(a, RList):
        a, b, k = _lm_coef(a)
        if k > 2:
            sess.warn("only using the first two of %d regression coefficients" % k, call)
        lines.append(("ab", a, b))
    elif a is not MISSING and a is not NULL:
        if b in (MISSING, NULL) and isinstance(a, RVector) and a.attrs and "class" in a.attrs:
            # (an object alone is asked for its coefficients: an error for a date, R 4.5.3)
            raise NotSupported("abline() of an object of class \"%s\"" % a.attrs["class"].data[0])
        av = _numbers(a, "abline(a =)")
        if len(av) == 2 and b in (MISSING, NULL):
            lines.append(("ab", av[0], av[1]))
        elif len(av) == 1 and b not in (MISSING, NULL):
            bv = _numbers(b, "abline(b =)")
            if len(bv) != 1:
                raise NotSupported("abline(b =) other than one number")
            lines.append(("ab", av[0], bv[0]))
        else:
            raise NotSupported("abline(a =) of this length")
    elif b is not MISSING and b is not NULL:
        raise NotSupported("abline(b =) without a")
    for n, kind in (("h", "h"), ("v", "v")):
        v = _arg(args, n)
        if v is not MISSING and v is not NULL:
            lines.extend((kind, e) for e in _numbers(v, "abline(%s =)" % n) if e is not None)
    for line in lines:
        if line[0] == "ab" and not all(e is not None and e == e and abs(e) != math.inf for e in line[1:]):
            raise _error("'a' and 'b' must be finite", where, frames)
    lines = [line for line in lines if line[0] == "ab" or (line[1] == line[1] and abs(line[1]) != math.inf)]
    for line in lines:
        if line[0] in ("h", "v"):
            axis = "y" if line[0] == "h" else "x"
            pos = _logged([line[1]], axis, page.log)[0]
            if pos is None:
                continue
            line = line[0], pos
        _add(sess, page, ("line", line, style))
    sess.visible = False
    return NULL


_DASHES = ((), (), (4, 4), (1, 3), (1, 3, 4, 3), (7, 3), (2, 2, 6, 2))
_FILL_PCH = frozenset((21, 22, 23, 24, 25))


def _lm_coef(fit):
    """A fitted lm's intercept and slope (its first two coefficients), for abline."""
    cls = fit.attrs.get("class") if fit.attrs else None
    if cls is None or "lm" not in cls.data:
        raise NotSupported("abline() of a list other than a fitted lm")
    names = fit.attrs.get("names")
    coef = fit.data[names.data.index("coefficients")] if names is not None and "coefficients" in names.data else None
    if not isinstance(coef, RVector) or coef.type != "double" or len(coef.data) < 2:
        raise NotSupported("abline() of an lm fit without an intercept and a slope")
    a, b = coef.data[0], coef.data[1]
    return (None if a is None else float(a)), (None if b is None else float(b)), len(coef.data)


# ------------------------------------------------------------------ drawing

def _drawn_ticks(lo, hi):
    """The default axes' ticks as drawn: _ticks's, or, for a window past 1e250 that pretty() doesn't take yet, the
    renderer's own nice ticks (as before pretty() drew them), so such a plot is still drawn."""
    try:
        return _ticks(lo, hi)
    except NotSupported:
        top = max(abs(lo), abs(hi))
        if top > 1e250 or top < 1e-200:
            # (past pretty()'s range: the same ticks 10^100 times smaller, or 10^200 times larger, their digits kept)
            by, back = (1e-100, 100) if top > 1 else (1e200, -200)
            other = [("%.14e" % t).split("e") for t in _ticks(lo * by, hi * by)]
            return [float("%se%d" % (digits, int(power) + back)) for digits, power in other]
        ticks, step = _graphics.nice_ticks(lo, hi)
        eps = _TICK_ALLOWANCE * step
        return [t for t in ticks if lo - eps <= t <= hi + eps]


# (a default tick outside the window by up to 1e-10 of the ticks' distance is still one of the axis's: R 4.5.3's axis(1)
# has it at 0.99e-10 and not at 1.01e-10, below and above, for ticks 1 and 2 apart: graphics/test_10
# axis-tick-just-outside)
_TICK_ALLOWANCE = 1e-10


def _ticks(lo, hi):
    """The axis ticks inside [lo, hi], as R's graphics engine chooses them."""
    # (pretty()'s values for the window with par("lab")'s 5 intervals (?par), those inside it, e.g. 1, 1.5, ..., 4 for
    # plot(1:4). ?pretty, Details: axes are computed with high.u.bias = 0.8 and u5.bias = 1.7. R 4.5.3's axis(1) either
    # side of the widths where the unit changes, which 0.79, 0.81, 1.69 and 1.71 each miss: graphics/test_10
    # axis-ticks-unit)
    from .pretty import pretty_values
    ticks = pretty_values(lo, hi, 5, high_u_bias=0.8, u5_bias=1.7)
    eps = _TICK_ALLOWANCE * (ticks[1] - ticks[0]) if len(ticks) > 1 else 0.0
    return [0.0 if t == 0 else t for t in ticks if lo - eps <= t <= hi + eps]


def _tick_labels(ticks):
    """The ticks' labels, as format() writes the vector (common decimals), without padding."""
    return [s.strip() for s in fmt.format_real(ticks)]


class _Literal:
    """Text drawn as written (the renderer's markup hook): R doesn't read $...$ as math."""

    def svg(self, text, size):
        return _graphics._esc(text)

    def plain(self, text):
        return text


class _Figure:
    """A page as the host shows it: its SVG, and its description as text."""

    def __init__(self, sheet, nr=1, nc=1, bycol=False):
        self.svg, self.text = _render_sheet(sheet, nr, nc, bycol)

    def _repr_mimebundle_(self, include=None, exclude=None):
        return {"image/svg+xml": self.svg, "text/plain": self.text}

    def __repr__(self):
        return self.text


def _render_sheet(sheet, nr, nc, bycol):
    """A page's SVG and description: its plots in the layout's places, row by row (by column for mfcol)."""
    G = _graphics
    panels = []
    for i, page in enumerate(sheet):
        r, c = (i % nr, i // nr) if bycol else (i // nc, i % nc)
        panels.append((_panel(page), page.panel or (c / nc, r / nr, 1.0 / nc, 1.0 / nr)))
    svg = G.render_svg(panels, _SIZE, _SIZE)
    return svg, G.describe_svg(svg)


def _render(page):
    return _render_sheet([page], 1, 1, False)


def _placeable(lo, hi):
    """The window along one axis as the renderer is given it: 0 to 1 in place of one it would widen."""
    # (_graphics' _range widens a span below 1e-12 of max(1, |lo|), by 1 to each side at lo = 0; 2e-12 as in _window)
    return (0.0, 1.0) if hi - lo < 2e-12 * max(1.0, abs(lo), abs(hi)) else (lo, hi)


def _panel(page):
    G = _graphics
    usr = _placeable(*page.usr0[:2]) + _placeable(*page.usr0[2:])
    x0, x1, y0, y1 = usr
    prims = []
    # (what is on a page with such a window, bars of 1e-300, moved with it)
    for item in page.items if usr == page.usr0 else [_moved(i, page.usr0, usr) for i in page.items]:
        if isinstance(item[-1], dict) and item[-1].get("col") == _BACKGROUND:
            # (in the background colour: invisible, so the page is the one without it, as R's)
            continue
        if item[0] == "xy":
            _, pairs, t, style = item
            prims.extend(_xy_prims(G, pairs, t, style, usr, page.pin, page.cex))
        elif item[0] == "line":
            _, line, style = item
            prims.append(_line_prim(G, line, style, usr))
        else:
            prims.extend(_annotation_prims(G, item, page))
    if page.bare:
        # (nothing at all, R 4.5.3's pdf(): without a frame the renderer would draw its two axis lines)
        opts = dict(xlabel="", ylabel="", xmin=x0, xmax=x1, ymin=y0, ymax=y1, frame=True, frame_hidden=True, legend=False,
                    xticks=[], xticklabels=[], yticks=[], yticklabels=[], margins=0)
    else:
        xt, xv = _axis_values(*page.usr0[:2], "x" in page.log)
        yt, yv = _axis_values(*page.usr0[2:], "y" in page.log)
        if usr != page.usr0:
            (_, _, xt, _, _), (_, _, yt, _, _) = (_moved(("axis", side, t, None, None), page.usr0, usr)
                                                  for side, t in ((1, xt), (2, yt)))
        opts = dict(xlabel=page.xlab, ylabel=page.ylab, xmin=x0, xmax=x1, ymin=y0, ymax=y1, frame=page.frame,
                    legend=False, xticks=xt, xticklabels=_tick_labels(xv), yticks=yt, yticklabels=_tick_labels(yv),
                    margins=0)
        if not page.frame and ([], []) in (page.xaxis, page.yaxis):
            # (bars, whose one axis has names only: without a frame the renderer's axes cross at 0, over the bars, and
            # the 0 where they cross has no label. So the frame's ticks and labels without its box, and the values' axis
            # line from the first tick to the last, as R 4.5.3's pdf() has it)
            opts.update(frame=True, frame_hidden=True)
            side, ticks = (2, yt) if page.yaxis is None else (1, xt)
            if ticks:
                prims.append(_Axis(side, [], [], page.line_in * _PX_PER_IN, (ticks[0], ticks[-1])))
            # (the label beyond the names, on title()'s line: the renderer leaves room for its own tick labels only)
            name = "xlab" if side == 2 else "ylab"
            if getattr(page, name):
                prims.extend(_annotation_prims(G, _title_item([], "barplot", name, getattr(page, name)), page))
                opts["xlabel" if side == 2 else "ylabel"] = ""
    if page.xaxis is not None:
        opts["xticks"], opts["xticklabels"] = page.xaxis
    if page.yaxis is not None:
        opts["yticks"], opts["yticklabels"] = page.yaxis
    if page.main is not None and not page.bare:
        opts["title"] = page.main
    # (the renderer's own sizes at par("cex") 1)
    opts.update(tick_size=10.5 * page.cex, label_size=12 * page.cex, title_size=14 * page.cex)
    # (R's titles and labels are plain text: "$x$" keeps its dollars)
    opts["markup"] = _Literal()
    # (the plot region at least par("mai")'s margins in from the figure's edges, as R's: what is drawn in a margin
    # (mtext(), axis(), title()) has room there; a margin past 40% of the page held to that)
    b, l, t, r = (min(m * _PX_PER_IN, 0.4 * _SIZE) if m == m else 0.0 for m in page.margins)
    opts["margins_at_least"] = (l, t, r, b)
    return G.Panel(prims, **opts)


# (pixels per inch: R's 7-inch page drawn 504 pixels across)
_PX_PER_IN = _SIZE / 7.0
# (text at cex = 1, in pixels)
_TEXT_PX = 12.0


class _MarginText(_graphics.Text):
    """Text in a margin of the plot region, as mtext() places it: `line` lines out from the side, at `at` along
    it (a data coordinate) or at the fraction `adj` of it; drawn where the plot region is laid out, unclipped."""

    def __init__(self, string, side, line, line_px, adj=0.5, at=None, **options):
        super().__init__(string, 0, 0, no_bbox=True, clip=False, **options)
        self.side, self.line, self.line_px, self.adj, self.at = side, line, line_px, adj, at

    def svg(self, P):
        o = self.options
        off = self.line * self.line_px
        if self.side in (1, 3):
            x = P.map(self.at, P.ylo)[0] if self.at is not None else P.left + P.w * self.adj
            if not math.isfinite(x):
                return ""
            if self.side == 1:
                p, o["vertical_alignment"] = (x, P.top + P.h + off), "top"
            else:
                p, o["vertical_alignment"] = (x, P.top - off), "baseline"
            o["rotation"] = 0
        else:
            y = P.map(P.xlo, self.at)[1] if self.at is not None else P.top + P.h * (1 - self.adj)
            if not math.isfinite(y):
                return ""
            # (read from bottom to top on both sides, as R's (las = 0): its foot toward the plot)
            o["rotation"] = 90
            if self.side == 2:
                p, o["vertical_alignment"] = (P.left - off, y), "baseline"
            else:
                p, o["vertical_alignment"] = (P.left + P.w + off, y), "top"
        svg = self._svg_at(P, p)
        font = o.get("font", 1)
        weight = ' font-weight="bold"' if font in (2, 4) else ""
        italic = ' font-style="italic"' if font in (3, 4) else ""
        return "<g%s%s>%s</g>" % (weight, italic, svg) if weight or italic else svg


class _AdjText(_graphics.Text):
    """text() with adj's vertical value 0 or 1: its baseline at y (0: the box's bottom, for text without
    descenders), or a capital's height below it (1: the box's top at y), drawn with an explicit baseline so every
    renderer places it alike. R 4.5.3 draws adj = c(0.5, 0) and c(0.5, 1) 8.62 points apart at 12 points: a
    capital's height, 0.718 em."""

    def __init__(self, string, x, y, vadj, **options):
        super().__init__(string, x, y, **options)
        self.vadj = vadj

    def _svg_at(self, P, p):
        self.options["vertical_alignment"] = "baseline"
        return super()._svg_at(P, (p[0], p[1] + self.vadj * _CAP_EM * self._px()))


_CAP_EM = 0.718


class _Axis(_graphics.Primitive):
    """axis(): its line from the first tick to the last along the side, the ticks (half a line long, outward:
    par("tcl")) and their labels a line out (par("mgp")[2]); the labels alone for the names under bars."""
    kind = "axis"

    def __init__(self, side, ticks, words, line_px, extent=None, fontsize=_TEXT_PX, words_only=False):
        super().__init__(clip=False)
        self.words_only = words_only
        self.fontsize = fontsize
        self.side, self.ticks, self.words, self.line_px = side, ticks, words, line_px
        # (the line's ends along the side, data coordinates; None: from the first tick to the last)
        self.extent = extent

    def svg(self, P):
        G = _graphics
        tick = 0.5 * self.line_px
        path, labels = [], []
        def along(t):
            q = P.map(t, P.ylo) if self.side in (1, 3) else P.map(P.xlo, t)
            if q is None:
                return None
            v = q[0] if self.side in (1, 3) else q[1]
            return v if math.isfinite(v) else None
        pos = [v for v in map(along, self.ticks) if v is not None]
        ends = pos
        if self.extent is not None:
            ends = [v for v in map(along, self.extent) if v is not None] or pos
        if ends and not self.words_only:
            if self.side in (1, 3):
                y = P.top + P.h if self.side == 1 else P.top
                d = tick if self.side == 1 else -tick
                path.append("M%s %sH%s" % (G._fmt(min(ends)), G._fmt(y), G._fmt(max(ends))))
                path.extend("M%s %sv%s" % (G._fmt(x), G._fmt(y), G._fmt(d)) for x in pos)
            else:
                x = P.left if self.side == 2 else P.left + P.w
                d = -tick if self.side == 2 else tick
                path.append("M%s %sV%s" % (G._fmt(x), G._fmt(min(ends)), G._fmt(max(ends))))
                path.extend("M%s %sh%s" % (G._fmt(x), G._fmt(y), G._fmt(d)) for y in pos)
        out = ['<path d="%s" stroke="currentColor" stroke-width="0.8" fill="none"/>' % "".join(path)] if path else []
        for t, w in zip(self.ticks, self.words):
            if w:
                out.append(_MarginText(w, self.side, 1.0, self.line_px, at=t, fontsize=self.fontsize).svg(P))
        return "<g>%s</g>" % "".join(out)

    def describe(self):
        shown = [w for w in self.words if w]
        return "%s on side %d%s" % ("names" if self.words_only else "axis", self.side, (" (%s)" % ", ".join('"%s"' % w for w in shown)) if shown else "")


class _Bars(_graphics.Rects):
    """barplot()'s bars: not cut at the plot region but at their figure, whose place on the page is `fig`, par("fig")'s
    fractions (?barplot, xpd: "Should bars be allowed to go outside region?", TRUE by default; R 4.5.3's pdf() has the
    figure as the clip rectangle with par(mfrow = c(1, 2)))."""

    def __init__(self, rects, fig, **options):
        # (under: unclipped, and below the axis, the names and what is added later, which R draws over the bars)
        super().__init__(rects, under=True, **options)
        self.fig = fig

    def svg(self, P):
        G = _graphics
        body = super().svg(P)
        width, height = P.fig
        x0, x1, y0, y1 = self.fig
        clip = "sbclip%d" % G._next_id()
        return ('<clipPath id="%s"><rect x="%s" y="%s" width="%s" height="%s"/></clipPath><g clip-path="url(#%s)">%s</g>'
                % (clip, G._fmt(x0 * width), G._fmt((1 - y1) * height), G._fmt((x1 - x0) * width),
                   G._fmt((y1 - y0) * height), clip, body))


class _Arrows(_graphics.Primitive):
    """arrows(): each a segment with R's heads, two strokes `length` (pixels here) long at `angle` degrees either
    side of the shaft, at the end (code 2), the start (1) or both (3), as ?arrows draws them."""
    kind = "segments"

    def __init__(self, quads, code, length, angle, color, width):
        super().__init__()
        self.quads, self.code, self.length, self.angle, self.color, self.width = quads, code, length, angle, color, width

    def svg(self, P):
        G = _graphics
        d = []
        th = math.radians(self.angle)
        for a, b, c, e in self.quads:
            p, q = P.map(a, b), P.map(c, e)
            if p is None or q is None:
                continue
            d.append("M%s %sL%s %s" % (G._fmt(p[0]), G._fmt(p[1]), G._fmt(q[0]), G._fmt(q[1])))
            for tip, tail, on in ((q, p, self.code in (2, 3)), (p, q, self.code in (1, 3))):
                dx, dy = tail[0] - tip[0], tail[1] - tip[1]
                n = math.hypot(dx, dy)
                if not on or n == 0:
                    continue
                ux, uy = dx / n, dy / n
                for sgn in (1, -1):
                    cs, sn = math.cos(sgn * th), math.sin(sgn * th)
                    hx, hy = ux * cs - uy * sn, ux * sn + uy * cs
                    d.append("M%s %sL%s %s" % (G._fmt(tip[0] + hx * self.length), G._fmt(tip[1] + hy * self.length),
                                               G._fmt(tip[0]), G._fmt(tip[1])))
        if not d:
            return ""
        return '<path d="%s" stroke="%s" stroke-width="%s" stroke-linecap="round" fill="none"/>' % (
            "".join(d), G._esc(self.color or "currentColor"), G._fmt(self.width))

    def describe(self):
        return "%d arrow%s" % (len(self.quads), "" if len(self.quads) == 1 else "s")


class _Box(_graphics.Primitive):
    """box(): the plot region's frame."""
    kind = "box"

    def __init__(self):
        super().__init__(clip=False)

    def svg(self, P):
        G = _graphics
        return '<rect x="%s" y="%s" width="%s" height="%s" fill="none" stroke="currentColor" stroke-width="0.8"/>' % (
            G._fmt(P.left), G._fmt(P.top), G._fmt(P.w), G._fmt(P.h))

    def describe(self):
        return "box"


def _xy_prims(G, pairs, t, style, usr, pin, base):
    """The primitives of points or lines; pin: the plot region in inches, base: the plot's par("cex")."""
    # (without col: the page's ink, black on a light page, as points and par("col"))
    color = style["col"] or "currentColor"
    out = []
    width = _stroke(style["lwd"])
    lty = style.get("lty", 1)
    dash = ",".join("%g" % (d * width) for d in _DASHES[lty])
    if t == "b" and lty:
        # (type "b", measured in the PDF files R 4.5.3 writes: each segment stops short of both points by half the
        # height of a character, par("cin")[2] times par("cex") (?par), whatever the symbols: so at cex 0.5, 0.66, 0.83,
        # 1 and 2 and for text of 6, 12 and 24 points; one shorter than two gaps isn't drawn: none at 1 - 1e-9 times that length, one at
        # 1 + 1e-9 times. At exactly two gaps R draws some and leaves out others, as its rounding falls; here each is
        # drawn, a stroke of no length (a dot, with round ends), our own choice. So a length short of two gaps by no
        # more than rounding counts as two gaps: the ends' and the window's numbers are each off by up to 2^-53 of their
        # size)
        gap = 0.5 * _PAR_FIXED["cin"].data[1] * base
        sx, sy = usr[1] - usr[0], usr[3] - usr[2]
        for (x0, y0), (x1, y1) in zip(pairs, pairs[1:]):
            if None in (x0, y0, x1, y1):
                continue
            length = math.hypot((x1 - x0) / sx * pin[0], (y1 - y0) / sy * pin[1])
            rounded = 2.0 ** -53 * ((abs(x0) + abs(x1) + abs(usr[0]) + abs(usr[1])) / sx * pin[0]
                                    + (abs(y0) + abs(y1) + abs(usr[2]) + abs(usr[3])) / sy * pin[1])
            if length < 2 * gap - rounded:
                continue
            f = gap / length
            out.append(G.Line([x0 + f * (x1 - x0), x1 - f * (x1 - x0)], [y0 + f * (y1 - y0), y1 - f * (y1 - y0)],
                              color=color, thickness=width, dash=dash))
    if t in ("l", "o") and lty:
        # (a line breaks at a missing point, as R draws it)
        run = []
        for x, y in pairs + [(None, None)]:
            if x is None or y is None:
                if len(run) > 1:
                    out.append(G.Line([p[0] for p in run], [p[1] for p in run], color=color, thickness=width, dash=dash))
                run = []
            else:
                run.append((x, y))
    if t in ("p", "b", "o") and style["cex"] > 0 and style["pch"] is not None:
        kept = [(x, y) for x, y in pairs if x is not None and y is not None]
        if isinstance(style["pch"], str):
            out.extend(G.Text(style["pch"], x, y, color=color, fontsize=_TEXT_PX * base * style["cex"], no_bbox=True)
                       for x, y in kept)
            return out
        ink = color or "currentColor"
        out.append(G.Points([p[0] for p in kept], [p[1] for p in kept],
                            **_symbol(style["pch"], base * style["cex"], style["lwd"], ink, style.get("bg"))))
    return out


def _line_prim(G, line, style, usr):
    color, width = style["col"] or "currentColor", _stroke(style["lwd"])
    if line[0] == "h":
        return G.AxLine(line[1], False, color=color, thickness=width)
    if line[0] == "v":
        return G.AxLine(line[1], True, color=color, thickness=width)
    _, a, b = line
    x0, x1 = usr[0], usr[1]
    return G.Line([x0, x1], [a + b * x0, a + b * x1], color=color, thickness=width, dash=style.get("dash"))


def _plot_function(sess, call, args, f):
    """plot(f, from, to): curve() of f, its y argument being `from` (?curve). The y label is f's expression as the call
    wrote it, "function(x) x + 1" too, and of one that takes several lines the first (R 4.5.3's pdf(); a new line starts
    past 60 characters there)."""
    vals = {}
    # (plot.function's formals are x, y = 0, to = 1, from = y: R matches the call's arguments to them afresh, the named
    # ones by name and then the ones given by position, in their order, to the formals still unnamed, x, y, to, from;
    # from defaults to y. So plot(f, 0, 1, to = 2) has y 0 and from 1, R 4.5.3)
    formals = [p for p in _plot_sig().formals if p != DOTS]

    def _matched(tag):
        if tag in formals:
            return tag
        hits = [p for p in formals if p.startswith(tag)]
        return hits[0] if len(hits) == 1 else None
    taken = {_matched(tag) for tag, _ in call.args if tag}
    free = [p for p in formals if p not in taken]
    positional = sum(1 for tag, _ in call.args if not tag)
    given = dict(args)
    # (the values given by position, in their order: plot's own matching put them in its free formals, in order)
    by_position = [given.get(slot, MISSING) for slot in free[:positional]]
    named = {}
    for name, v in args:
        if name == "x" or name in free[:positional] or v is MISSING:
            continue
        named[name] = v
    pf = {}
    for name in ("y", "to", "from"):
        if name in named:
            pf[name] = named.pop(name)
    open_slots = [p for p in ("x", "y", "to", "from") if p not in pf and not (p == "x" and "x" in taken)]
    if len(by_position) > len(open_slots):
        raise NotSupported("plot() of a function with more arguments by position than x, y, to and from")
    for slot, v in zip(open_slots, by_position):
        if slot != "x" and v is not MISSING:
            pf[slot] = v
    if "from" not in pf and "y" in pf:
        pf["from"] = pf["y"]
    pf.pop("y", None)
    vals.update(pf)
    for name, v in named.items():
        if name not in ("n", "xlab", "ylab", "main", "col", "lwd", "ylim", "type"):
            raise NotSupported("plot(%s =) of a function" % name)
        vals[name] = v
    from .eval import argument_expr
    e = argument_expr(_expression(call, "x", _plot_sig()))
    if isinstance(e, Sym):
        label = e.name
    elif isinstance(e, Lang):
        label = fmt.deparse_lines(e)[0]
    elif "ylab" in vals:
        label = None  # (a function's value itself, do.call(plot, list(sin)): refused by _curve unless ylab is given)
    else:
        raise NotSupported("plot() of a function's value without ylab")
    # (from, or y without it, is evaluated before ylab, to and the others: graphics/test_14 plot-function-order)
    args = _read(sess, list(vals.items()), "from")
    return _curve(sess, call, e, args, f, label)

# ------------------------------------------------------------------ the device and par()
#
# R's graphics device, as Rscript's: opened by the first graphics call (par() too, and a call that fails because no
# plot is open), closed by dev.off(). Its parameters (par()) hold R's defaults on that device (R 4.5.3, a black box:
# par(name) of each). The layout ones (mfrow, mfcol) place each plot() on the page; the margin ones (mar, mai, mgp,
# oma, omi, mex, pty) are kept and returned, and don't move our drawing (values, not pixels: design section 5.5);
# the drawing ones (col, cex, pch, lwd, ...) are kept at their defaults until their drawing is modelled: setting one
# to another value is refused, never drawn wrong.

_CSI = 0.2  # (par("csi"): the line height in inches, from which mar and mai convert)


def _iv(*v):
    return RVector("integer", list(v))


def _dv(*v):
    return RVector("double", [float(e) if e is not None else None for e in v])


def _cv(*v):
    return RVector("character", list(v))


def _lv(*v):
    return RVector("logical", list(v))


# (name: (default, kind, length, check)): kind "int", "num" or "chr" or "lgl"; check a predicate on the values, or a
# tuple of the strings allowed; "layout", "margin" and "draw" say what setting it does
_PAR = {
    "mfrow": (_iv(1, 1), "int", 2, lambda v: all(e >= 1 for e in v), "layout"),
    "mfcol": (_iv(1, 1), "int", 2, lambda v: all(e >= 1 for e in v), "layout"),
    "mar": (_dv(5.1, 4.1, 4.1, 2.1), "num", 4, lambda v: all(e >= 0 for e in v), "margin"),
    # (mar's lines of 14.4 device units, 72 to the inch: R's doubles, a last bit from 1.02, 0.82 and 0.42)
    "mai": (_dv(1.0199999999999998, 0.8199999999999998, 0.8199999999999998, 0.42), "num", 4, lambda v: all(e >= 0 for e in v), "margin"),
    "oma": (_dv(0, 0, 0, 0), "num", 4, lambda v: all(e >= 0 for e in v), "margin"),
    "omi": (_dv(0, 0, 0, 0), "num", 4, lambda v: all(e >= 0 for e in v), "margin"),
    "mgp": (_dv(3, 1, 0), "num", 3, None, "margin"),
    "mex": (_dv(1), "num", 1, lambda v: v[0] > 0, "margin"),
    "pty": (_cv("m"), "chr", 1, ("m", "s"), "margin"),
    "ask": (_lv(False), "lgl", 1, None, "margin"),
    "cex": (_dv(1), "num", 1, lambda v: v[0] > 0, "draw"),
    "cex.axis": (_dv(1), "num", 1, lambda v: v[0] > 0, "draw"),
    "cex.lab": (_dv(1), "num", 1, lambda v: v[0] > 0, "draw"),
    "cex.main": (_dv(1.2), "num", 1, lambda v: v[0] > 0, "draw"),
    "cex.sub": (_dv(1), "num", 1, lambda v: v[0] > 0, "draw"),
    "las": (_iv(0), "int", 1, lambda v: v[0] in (0, 1, 2, 3), "draw"),
    "lty": (_cv("solid"), "chr", 1, None, "draw"),
    "lwd": (_dv(1), "num", 1, lambda v: v[0] >= 0, "draw"),
    "col": (_cv("black"), "chr", 1, None, "draw"),
    "pch": (_iv(1), "int", 1, None, "draw"),
    "bg": (_cv("transparent"), "chr", 1, None, "draw"),
    "fg": (_cv("black"), "chr", 1, None, "draw"),
    "xpd": (_lv(False), "lgl", 1, None, "draw"),
    "adj": (_dv(0.5), "num", 1, None, "draw"),
    "ann": (_lv(True), "lgl", 1, None, "draw"),
    "bty": (_cv("o"), "chr", 1, ("o", "l", "7", "c", "u", "]", "n"), "draw"),
    "family": (_cv(""), "chr", 1, None, "draw"),
    "font": (_iv(1), "int", 1, lambda v: v[0] in (1, 2, 3, 4, 5), "draw"),
    "font.axis": (_iv(1), "int", 1, lambda v: v[0] in (1, 2, 3, 4, 5), "draw"),
    "font.lab": (_iv(1), "int", 1, lambda v: v[0] in (1, 2, 3, 4, 5), "draw"),
    "font.main": (_iv(2), "int", 1, lambda v: v[0] in (1, 2, 3, 4, 5), "draw"),
    "font.sub": (_iv(1), "int", 1, lambda v: v[0] in (1, 2, 3, 4, 5), "draw"),
    "lend": (_cv("round"), "chr", 1, ("round", "butt", "square"), "draw"),
    "ljoin": (_cv("round"), "chr", 1, ("round", "mitre", "bevel"), "draw"),
    "lmitre": (_dv(10), "num", 1, lambda v: v[0] >= 1, "draw"),
    "tck": (_dv(None), "num", 1, None, "draw"),
    "tcl": (_dv(-0.5), "num", 1, None, "draw"),
    "xaxs": (_cv("r"), "chr", 1, ("r", "i", "e", "s", "d"), "draw"),
    "yaxs": (_cv("r"), "chr", 1, ("r", "i", "e", "s", "d"), "draw"),
    "xaxt": (_cv("s"), "chr", 1, ("s", "l", "t", "n"), "draw"),
    "yaxt": (_cv("s"), "chr", 1, ("s", "l", "t", "n"), "draw"),
    "xlog": (_lv(False), "lgl", 1, None, "draw"),
    "ylog": (_lv(False), "lgl", 1, None, "draw"),
    "srt": (_dv(0), "num", 1, None, "draw"),
    "crt": (_dv(0), "num", 1, None, "draw"),
    "col.axis": (_cv("black"), "chr", 1, None, "draw"),
    "col.lab": (_cv("black"), "chr", 1, None, "draw"),
    "col.main": (_cv("black"), "chr", 1, None, "draw"),
    "col.sub": (_cv("black"), "chr", 1, None, "draw"),
    "lab": (_iv(5, 5, 7), "int", 3, None, "draw"),
    "lheight": (_dv(1), "num", 1, lambda v: v[0] > 0, "draw"),
    "new": (_lv(False), "lgl", 1, None, "draw"),
    "err": (_iv(0), "int", 1, None, "draw"),
    "mkh": (_dv(0.001), "num", 1, None, "draw"),
    "smo": (_dv(1), "num", 1, None, "draw"),
    "ps": (_iv(12), "int", 1, None, "draw"),
}
# (read only, the device's constants: R 4.5.3's values on Rscript's default device, 7 inches square)
_PAR_FIXED = {
    "din": _dv(7, 7), "cin": _dv(0.15, 0.2), "cra": _dv(10.8, 14.4), "ylbias": _dv(0.2),
}
# (derived from the layout, margins and plot. Refuse setting these directly.)
_PAR_DERIVED = ("fig", "fin", "pin", "plt", "cxy", "mfg", "xaxp", "yaxp")


def _open(sess):
    """The device, opened if it isn't: Rscript's is opened by the first graphics call, whatever it is."""
    if not getattr(sess, "graphics_open", False):
        sess.graphics_open = True
        sess.graphics_par = {k: v[0] for k, v in _PAR.items()}
        sess.graphics_sheet = []
        sess.graphics_fresh = False
        # (a plot without room failed over the current one; and a drawing call failed on this device)
        sess.graphics_void = sess.graphics_failed = False
        sess.graphics_bycol = False
        sess.graphics_panels = None
        # (the unit each pair of margins was last set in, "lines" (mar, oma) or "inches" (mai, omi): when mex or
        # cex changes, the other follows, R 4.5.3 a black box)
        sess.graphics_units = {"mar": "lines", "oma": "lines"}
        # (par("usr") set before any plot)
        sess.graphics_usr = (0.0, 1.0, 0.0, 1.0)
    return sess.graphics_par


def _close(sess):
    """The device closed: the page shown, its state gone (the next graphics call opens a new one)."""
    try:
        show_figure(sess)
    finally:
        sess.graphics_open = False
        sess.graphics_page = None
        sess.graphics_sheet = []


def _layout(sess):
    """Grid dimensions and traversal order. Explicit layout() rectangles are in graphics_panels."""
    p = _open(sess)
    nr, nc = p["mfrow"].data
    return nr, nc, getattr(sess, "graphics_bycol", False)


def _set_grid(sess, value, bycol=False, panels=None):
    p = _open(sess)
    p["mfrow"] = p["mfcol"] = value
    sess.graphics_bycol = bycol
    sess.graphics_panels = panels
    sess.graphics_fresh = True
    nr, nc = value.data
    # (0.83 and 0.66: ?par, mfrow)
    p["cex"] = _dv(0.66 if max(nr, nc) >= 3 else 0.83 if (nr, nc) == (2, 2) else 1.0)
    p["mex"] = _dv(1)
    _sync_margins(sess)


def _figure_count(sess):
    nr, nc, _ = _layout(sess)
    return len(sess.graphics_panels) if sess.graphics_panels else nr * nc


def _matrix_size(v, fn):
    dim = v.attrs.get("dim") if isinstance(v, RVector) and v.attrs else None
    if dim is None and isinstance(v, RVector):
        return len(v.data), 1
    if dim is None or len(dim.data) != 2:
        raise NotSupported("%s() without a vector or matrix" % fn)
    return tuple(dim.data)


def _edges(v, n, name):
    if isinstance(v, RVector) and v.attrs and "class" in v.attrs:
        # (R 4.5.3 takes dates here and stops at the next plot)
        raise NotSupported("layout(%s =) of an object of class \"%s\"" % (name, v.attrs["class"].data[0]))
    weights = [1] * n if v is MISSING else _numbers(v, "layout(%s =)" % name)
    if len(weights) != n or any(w is None or not math.isfinite(w) or w <= 0 for w in weights):
        raise NotSupported("layout(%s =) without one positive weight per cell" % name)
    total = sum(weights)
    if not math.isfinite(total):
        raise NotSupported("layout() with non-finite total weight")
    edges, at = [0.0], 0.0
    for w in weights:
        at += w
        edges.append(at / total)
    return edges


def layout(sess, call, args):
    """Figure numbers in column-major order. Each panel covers its numbered cells' bounding rectangle."""
    from . import mem
    mat = _arg(args, "mat")
    nr, nc = _matrix_size(mat, "layout")
    # (R 4.5.3's own limits, each named by its error; checked in this order)
    for k, limit, what in ((nr, 200, "rows"), (nc, 200, "columns"), (nr * nc, 10007, "cells")):
        if k > limit:
            raise RError("too many %s in layout, limit %d" % (what, limit), call)
    respect = _arg(args, "respect", _lv(False))
    if isinstance(respect, RVector) and respect.type != "logical" and len(respect.data) != nr * nc:
        raise RError("'respect' must be logical or matrix with same dimension as 'mat'", call)
    if (not nr or not nc or not isinstance(respect, RVector) or respect.type != "logical"
            or len(respect.data) != 1
            or _flag(respect)):
        raise NotSupported("layout() with empty dimensions or respect")
    with mem.reserve(nr * nc, "integer", (6 * nr * nc, "double")):
        bounds = {}
        for i, k in enumerate(_numbers(mat, "layout(mat =)")):
            if k is None or not math.isfinite(k) or k < 0 or k != int(k):
                raise NotSupported("layout() with invalid figure numbers")
            if k:
                r, c = i % nr, i // nr
                a, b, l, h = bounds.get(int(k), (r, r, c, c))
                bounds[int(k)] = min(a, r), max(b, r), min(l, c), max(h, c)
        n = max(bounds) if bounds else 0
        if not n or len(bounds) != n:
            raise RError("layout matrix must contain at least one reference\nto each of the values {1 ... %d}" % n, call)
        xs = _edges(_arg(args, "widths"), nc, "widths")
        ys = _edges(_arg(args, "heights"), nr, "heights")
        panels = []
        for i in range(1, n + 1):
            a, b, l, h = bounds[i]
            panels.append((a, l, (xs[l], ys[a], xs[h + 1] - xs[l], ys[b + 1] - ys[a])))
        _set_grid(sess, _iv(nr, nc), panels=panels)
    sess.visible = False
    return _iv(n)


def _geometry(sess, name, i=None):
    """par(name) of the figure numbered i from 0: by default the current one."""
    nr, nc, bycol = _layout(sess)
    if i is None:
        i = _figure_count(sess) - 1 if sess.graphics_fresh or not sess.graphics_sheet else len(sess.graphics_sheet) - 1
    if sess.graphics_panels:
        r, c, (x, y, w, h) = sess.graphics_panels[i]
    else:
        r, c = (i % nr, i // nr) if bycol else (i // nc, i % nc)
        x, y, w, h = c / nc, r / nr, 1 / nc, 1 / nr
    if name == "mfg":
        return _iv(r + 1, c + 1, nr, nc)
    if name == "fig":
        return _dv(x, x + w, 1 - y - h, 1 - y)
    p = sess.graphics_par
    b, l, t, r = p["omi"].data
    fw, fh = (7 - l - r) * w, (7 - b - t) * h
    if name == "fin":
        return _dv(fw, fh)
    outer = any(p["omi"].data)
    b, l, t, r = p["mai"].data
    if not outer:
        # (as fractions of the 7-inch page, which is how R has them, so pin and plt round as R's)
        l, r = (_ratio(e * (1 / 7), w) for e in (l, r))
        b, t = (_ratio(e * (1 / 7), h) for e in (b, t))
        plt = (l, 1 - r, b, 1 - t)
        pin = (plt[1] - plt[0]) * w / (1 / 7), (plt[3] - plt[2]) * h / (1 / 7)
    else:
        plt = _ratio(l, fw), 1 - _ratio(r, fw), _ratio(b, fh), 1 - _ratio(t, fh)
        pin = fw - l - r, fh - b - t
    if p["pty"].data == ["s"]:
        # (a square region in the middle of the margins)
        side = min(pin)
        x, y, dx, dy = (plt[0] + plt[1]) / 2, (plt[2] + plt[3]) / 2, _ratio(side, fw) / 2, _ratio(side, fh) / 2
        plt, pin = (x - dx, x + dx, y - dy, y + dy), (side, side)
    return _dv(*plt) if name == "plt" else _dv(*pin)


def _par_value(sess, name):
    """par(name)'s value, or None for a name that isn't a graphical parameter."""
    p = _open(sess)
    if name == "usr":
        page = _page(sess)
        return _dv(*(page.usr if page is not None else sess.graphics_usr))
    if name in p:
        return p[name]
    if name in ("mfg", "fig", "fin", "plt", "pin"):
        return _geometry(sess, name)
    if name in ("xaxp", "yaxp", "cxy"):
        page = _page(sess)
        if page is None or page.usr != page.usr0:
            raise NotSupported('par("%s") without the original plot window' % name)
        if name == "cxy":
            pin = _geometry(sess, "pin").data
            values = []
            for i, axis in enumerate("xy"):
                lo, hi = page.usr[2 * i:2 * i + 2]
                if axis in page.log:
                    lo, hi = 10.0 ** lo, 10.0 ** hi
                values.append(_ratio((hi - lo) * _PAR_FIXED["cin"].data[i], pin[i]))
            return _dv(*values)
        lo, hi = page.usr[:2] if name == "xaxp" else page.usr[2:]
        logged = name[0] in page.log
        if logged:
            a, b = _decades(lo, hi)
            if a < b:
                return _dv(10.0 ** a, 10.0 ** b, 3 if b - a < 3 else 2 if b - a == 3 else 1)
        _, values = _axis_values(lo, hi, logged)
        if len(values) < 2:
            raise NotSupported('par("%s") with fewer than two ticks' % name)
        return _dv(values[0], values[-1], (len(values) - 1) * (-1 if logged else 1))
    if name == "csi":
        # (the line height in inches, scaled with cex: 0.2 at cex 1, 0.166 at a 2 x 2 layout's 0.83)
        return _dv(_CSI * p["cex"].data[0])
    if name == "page":
        # (whether the next plot starts a new page: none drawn yet, the page full, or its layout just set)
        sheet = sess.graphics_sheet
        return _lv(bool(sess.graphics_fresh or not sheet or len(sheet) >= _figure_count(sess)))
    if name in _PAR_FIXED:
        return _PAR_FIXED[name]
    return None


# (read only: setting one is R's warning, and its value is returned unchanged)
_PAR_READ_ONLY = ("din", "cin", "cra", "ylbias", "csi", "page")


def _par_coerce(name, v):
    """v as par(name =)'s values: R's error for a wrong length or value ("length", "value"), or "range" for an
    integer past R's range (its coercion warning, then the value's error); values R coerces with a warning (a string
    for a number) are refused."""
    default, kind, length, check, _ = _PAR[name]
    if not isinstance(v, RVector) or v.attrs and set(v.attrs) - {"names"}:
        raise NotSupported("par(%s =) of this kind of value" % name)
    if kind in ("int", "num"):
        if v.type == "character":
            raise NotSupported("par(%s =) of strings" % name)
        if v.type not in ("integer", "double", "logical"):
            raise NotSupported("par(%s =) of this kind of value" % name)
        vals = [None if e is None else float(e) for e in v.data]
        if len(vals) != length:
            return "length", None
        if kind == "int" and any(e is not None and e == e and not abs(e) < 2 ** 31 for e in vals):
            return "range", None
        if any(e is None or e != e or abs(e) == math.inf for e in vals):
            return "value", None
        if kind == "int":
            vals = [int(e) for e in vals]  # (truncated, as R's par(mfrow = c(1.5, 2)) is 1 2)
        if check is not None and not check(vals):
            return "value", None
        return None, (_iv(*vals) if kind == "int" else _dv(*vals))
    if kind == "lgl":
        if v.type != "logical" or len(v.data) != 1 or v.data[0] is None:
            raise NotSupported("par(%s =) other than TRUE or FALSE" % name)
        return None, _lv(v.data[0])
    if v.type != "character":
        if isinstance(check, tuple):
            return "value", None
        raise NotSupported("par(%s =) other than a string" % name)
    if len(v.data) != length:
        return "length", None
    if isinstance(check, tuple) and v.data[0] not in check:
        return "value", None
    return None, _cv(*v.data)


def _same(a, b):
    return a.type == b.type and list(a.data) == list(b.data)


def _sync_margins(sess):
    """Each pair of margins (mar and mai, oma and omi) agreeing again after mex or cex changed: the one last set
    kept, the other converted by mex (?par: a line of margin is mex times the default character's height, par("csi")).
    The conversion goes through the device's units: R 4.5.3's mai is finite for a mar of 1.24e307 and Inf for one of
    1.25e307, where 14.4 times it passes the largest double, and its mar finite for a mai of 2.4e306 and Inf for one of
    2.6e306, where 72 times it does (graphics/test_10 margins-overflow). Past the range Inf, and Inf over Inf NaN
    (graphics/test_2 margins-extreme-units). The order of the products is R's for the default margins at mex 1; at other
    values the last bit can differ from R's."""
    p = sess.graphics_par
    cex, mex = p["cex"].data[0], p["mex"].data[0]
    line = mex * cex * _LINE_UNITS
    for lines, inches in (("mar", "mai"), ("oma", "omi")):
        if sess.graphics_units[lines] == "lines":
            # (Inf once the device units overflow, though the inches wouldn't, R 4.5.3)
            p[inches] = _dv(*[e * (line * (1 / _UNITS_PER_IN)) if math.isfinite(e * line) else e * line
                              for e in p[lines].data])
        else:
            p[lines] = _dv(*[_ratio(e * _UNITS_PER_IN, line) for e in p[inches].data])


# (the device's units: 72 to the inch, and a line of text at cex 1 and mex 1 14.4 of them. par("cra") is the default
# character's size in units and par("cin") in inches (?par): R 4.5.3 has 10.8 by 14.4 and 0.15 by 0.2, graphics/test_10
# margins-units)
_UNITS_PER_IN, _LINE_UNITS = 72.0, 14.4


def _ratio(a, b):
    """a / b as a double's: a zero b gives Inf (NaN for a zero or NaN a), Inf over Inf NaN."""
    if b == 0:
        return math.nan if a == 0 or a != a else math.copysign(math.inf, a)
    return a / b


def _par_name(n):
    return "NA" if n is None else n


def par(sess, call, args):
    """par(): the device's graphical parameters, read (par("mfrow"), par(c("mfrow", "mar"))) or set (par(mfrow =
    c(2, 1)), par(oldpar)); setting returns the old values, invisibly, so par(old) restores them."""
    _open(sess)
    if not args:
        raise NotSupported("par() with no arguments")
    sets, gets = [], []
    for i, (name, v) in enumerate(args, 1):
        if name == "no.readonly":
            raise NotSupported("par(no.readonly =)")
        if name:
            sets.append((name, v))
        elif isinstance(v, RList):
            names = v.attrs.get("names") if v.attrs else None
            if not v.data:
                continue
            if names is None:
                sess.warn("argument %d does not name a graphical parameter" % i, call)
                continue
            if any(n in ("", None) for n in names.data):
                raise NotSupported("par() of a list with unnamed elements")
            sets.extend((n, e) for n, e in zip(names.data, v.data))
        elif isinstance(v, RVector) and v.type == "character" and not v.attrs:
            gets.extend(v.data)
        elif v is NULL:
            continue
        else:
            sess.warn("argument %d does not name a graphical parameter" % i, call)
    if sets and gets:
        raise NotSupported("par() reading and setting at once")
    out_names, out_vals = [], []
    if gets:
        for name in gets:
            val = None if name is None else _par_value(sess, name)
            if val is None:
                sess.warn("\"%s\" is not a graphical parameter" % _par_name(name), call)
            out_names.append(name)
            out_vals.append(NULL if val is None else val)
        if len(gets) == 1 and len(args) == 1 and isinstance(args[0][1], RVector) and len(args[0][1].data) == 1:
            sess.visible = True
            return out_vals[0]
        sess.visible = True
        return RList(out_vals, {"names": _cv(*out_names)})
    p = sess.graphics_par
    for name, v in sets:
        if name == "usr":
            vals = _numbers(v, "par(usr =)")
            if len(vals) != 4:
                raise RError("graphical parameter \"usr\" has the wrong length", call)
            if any(e is None or e != e or abs(e) == math.inf for e in vals) or vals[0] == vals[1] or vals[2] == vals[3]:
                raise RError("invalid value specified for graphical parameter \"usr\"", call)
            out_names.append(name)
            out_vals.append(_par_value(sess, "usr"))
            page = _page(sess)
            if page is None:
                # (before any plot: kept, and par("usr") is it, until a plot sets its own)
                sess.graphics_usr = tuple(vals)
            else:
                page.usr = tuple(vals)
            continue
        if name not in _PAR:
            if name in _PAR_READ_ONLY:
                sess.warn("graphical parameter \"%s\" cannot be set" % name, call)
                out_names.append(name)
                out_vals.append(_par_value(sess, name))
                continue
            if name in _PAR_DERIVED:
                raise NotSupported("par(%s =)" % name)
            sess.warn("\"%s\" is not a graphical parameter" % _par_name(name), call)
            out_names.append(name)
            out_vals.append(NULL)
            continue
        problem, value = _par_coerce(name, v)
        if problem == "range":
            sess.warn("NAs introduced by coercion to integer range", call)
            problem = "value"
        if problem == "length":
            raise RError("graphical parameter \"%s\" has the wrong length" % name, call)
        if problem == "value":
            raise RError("invalid value specified for graphical parameter \"%s\"" % name, call)
        out_names.append(name)
        out_vals.append(p[name])
        role = _PAR[name][4]
        if role == "draw" and not _same(value, p[name]):
            raise NotSupported("par(%s =) other than its current value" % name)
        p[name] = value
        if role == "layout":
            # (mfrow and mfcol are one setting, read either way; the next plot starts a new page. As ?par says, a
            # layout sets the base cex: 0.83 for two rows and two columns, 0.66 for three or more of either, else 1;
            # and mex goes back to 1; the margins follow (R 4.5.3, a black box))
            _set_grid(sess, value, name == "mfcol")
        elif name in ("mar", "mai", "oma", "omi", "mex"):
            if name in ("mar", "oma"):
                sess.graphics_units[name] = "lines"
            elif name in ("mai", "omi"):
                sess.graphics_units["mar" if name == "mai" else "oma"] = "inches"
            _sync_margins(sess)
    sess.visible = False
    return RList(out_vals, {"names": _cv(*out_names)})


def dev_off(sess, call, args):
    """dev.off(which): the device closed (Rscript's, device 2), its page shown; R's value names the device now
    current: the null device, or the open device when `which` named another."""
    which = 2
    if args:
        if len(args) > 1 or args[0][0] not in (None, "which"):
            raise NotSupported("dev.off() of more arguments")
        w = _one(args[0][1], "dev.off(which =)", None)
        if w is None or not math.isfinite(w) or w < 1:
            raise NotSupported("dev.off(which =) other than a device number")
        which = int(w)
    if which == 1:
        raise RError("cannot shut down device 1 (the null device)", call)
    sess.visible = True
    if not getattr(sess, "graphics_open", False):
        if not args:
            raise RError("cannot shut down device 1 (the null device)", call)
        # (no device open: nothing to close, the null device current, R 4.5.3)
        return RVector("integer", [1], {"names": _cv("null device")})
    if which != 2:
        # (not the open device: it stays open and current)
        return RVector("integer", [2], {"names": _cv("pdf")})
    _close(sess)
    return RVector("integer", [1], {"names": _cv("null device")})


def graphics_off(sess, call, args):
    """graphics.off(): every device closed, silently."""
    if getattr(sess, "graphics_open", False):
        _close(sess)
    sess.visible = False
    return NULL


# ------------------------------------------------------------------ annotations on the current plot
#
# text(), mtext(), title(), axis(), box(), segments(), arrows(), rect() and polygon() draw on the current plot and
# return NULL invisibly (axis() its tick positions); with no plot, each is R's "plot.new has not been called yet"
# (R 4.5.3, a black box), after the device opened.



def _current(sess, call):
    return _started(sess, call)


def _strings(v, what, na="NA"):
    """A vector's elements as text, as as.character() writes them (numbers as R prints each alone); an NA as `na`."""
    if isinstance(v, RVector) and v.type == "character":
        return [na if e is None else e for e in v.data]
    if isinstance(v, RVector) and v.type in ("integer", "double", "logical") and (not v.attrs or set(v.attrs) <= {"names"}):
        return [na if e is None else fmt.format_elements(RVector(v.type, [e]), False)[0].strip() for e in v.data]
    raise NotSupported("%s of this kind of value" % what)


def _drawn(sess, page, item):
    if page.log:
        def logged(v):
            if v is None or v <= 0:
                raise NotSupported("annotations at nonpositive logarithmic positions")
            return math.log10(v)
        identity = lambda v: v
        item = _map_annotation(item, logged if "x" in page.log else identity, logged if "y" in page.log else identity)
    _add(sess, page, item)
    sess.visible = False
    return NULL


def _plain_col(args, fn, call_text, frames):
    cols = _colour(_arg(args, "col"), fn, call_text, frames)
    if cols is None or isinstance(cols, str):
        return cols
    if len(set(cols)) > 1:
        raise NotSupported("%s(col =) of more than one colour" % fn)
    return cols[0] if cols else None


def _only(args, allowed, fn):
    for n, v in args:
        if n not in allowed and v is not MISSING:
            raise NotSupported("%s(%s =)" % (fn, n) if n else "%s() with more unnamed arguments" % fn)


def text(sess, call, args):
    """text(x, y, labels): labels at the points."""
    _only(args, ("x", "y", "labels", "adj", "col", "cex"), "text")
    # (R's error names text.default, the method the call reached, under text)
    from .values import Lang, sym
    try:
        page = _current(sess, Lang(sym("text.default"), call.args))
    except RError as e:
        e.frames = ["text", "text.default"]
        raise
    # (coordinates of different lengths are recycled to the longer, R 4.5.3)
    xs, ys, has_y, _ = _xy_labelled(call, [("x", _arg(args, "x")), ("y", _arg(args, "y"))], "text", "text.default",
                                    ["text"], recycle=True)
    labels = _arg(args, "labels")
    if labels in (MISSING, NULL):
        labels = [str(i) for i in range(1, len(xs) + 1)]
    else:
        labels = _strings(labels, "text(labels =)", na=None)
        if not labels:
            raise _error("zero-length 'labels' specified", fmt.deparse(Lang(sym("text.default"), call.args)),
                         ["text", "text.default"])
    n = max(len(xs), len(labels))
    # (an NA label isn't drawn, as R's)
    pts = [(xs[i % len(xs)], ys[i % len(ys)], labels[i % len(labels)]) for i in range(n)] if xs else []
    pts = [p for p in pts if p[2] is not None]
    cex = _number1(_arg(args, "cex"), "text(cex =)", 1.0)
    adj = _numbers(_arg(args, "adj"), "text(adj =)") if _arg(args, "adj") not in (MISSING, NULL) else []
    # (an empty adj is the default, centred, as R's)
    adj = [a for a in adj if a is not None] or [0.5]
    # (adj's second value places the text's box vertically: 0 its bottom at y, 1 its top, 0.5 centred, the default;
    # other fractions aren't drawn yet, so refused rather than drawn at the nearest)
    vadj = adj[1] if len(adj) > 1 else 0.5
    if vadj not in (0.0, 0.5, 1.0):
        raise NotSupported("text(adj =) with a vertical adjustment other than 0, 0.5 or 1")
    return _drawn(sess, page, ("text", pts, adj[0], cex, _plain_col(args, "text", fmt.deparse(Lang(sym("text.default"), call.args)), ["text", "text.default"]), vadj))


def mtext(sess, call, args):
    """mtext(text, side, line, adj): text in a margin of the current plot."""
    _only(args, ("text", "side", "line", "adj", "col", "at"), "mtext")
    page = _current(sess, call)
    words = _strings(_arg(args, "text"), "mtext(text =)", na=None) if _arg(args, "text") is not MISSING else []
    side = _side(sess, call, _one(_arg(args, "side"), "mtext(side =)", 3.0))
    line = _number1(_arg(args, "line"), "mtext(line =)", 0.0)
    adj = _number1(_arg(args, "adj"), "mtext(adj =)", 0.5)
    if not all(math.isfinite(v) for v in (line, adj)):
        raise NotSupported("mtext(line =, adj =) other than finite numbers")
    at = _arg(args, "at")
    if at not in (MISSING, NULL):
        raise NotSupported("mtext(at =)")
    col = _plain_col(args, "mtext", fmt.deparse(call), ["mtext"])
    if side not in (1, 2, 3, 4):
        # (a side other than 1 to 4, or NA, draws nothing, silently: R 4.5.3)
        sess.visible = False
        return NULL
    return _drawn(sess, page, ("mtext", words, side, line, adj, col))


def _side(sess, call, v):
    """A side as R coerces it to an integer: truncated; NA and NaN NA (None); past the integer range NA, with R's
    coercion warning."""
    if v is None or v != v:
        return None
    if not abs(v) < 2 ** 31:
        sess.warn("NAs introduced by coercion to integer range", call)
        return None
    return int(v)


def _title_item(args, fn, name, label):
    key = "lab" if name in ("xlab", "ylab") else name
    col = _colour(_arg(args, "col." + key), fn, fn + "(...)", [fn])
    size, font = 1, 1
    if name == "main":
        size = _number1(_arg(args, "cex.main"), fn + "(cex.main =)", 1.2)
        font = _number1(_arg(args, "font.main"), fn + "(font.main =)", 2)
        if font not in (1, 2, 3, 4) or not math.isfinite(size) or size <= 0:
            raise NotSupported(fn + "() with this title font or size")
    # (cex.main 1.2 and font.main 2 are par()'s in R 4.5.3. Lines: in its pdf() the baselines of sub, xlab and ylab are
    # those of mtext() on line 4, 3 and 3. main has the middle of its capitals halfway up the top margin, for margins of
    # 2, 4.1 and 8 lines and sizes 0.5, 1.2 and 2 alike: 0.359 of its size below the middle. The margin drawn is 4.1
    # lines. Of a title of several lines the block is in the middle, its baselines 1.2 times the size apart, and the
    # last one is placed here)
    middle = 4.1 / 2 - (_CAP_EM / 2 * 12 + 14.4 * label.count("\n") / 2) * size / _LINE_UNITS
    side, line = {"main": (3, middle), "sub": (1, 4), "xlab": (1, 3), "ylab": (2, 3)}[name]
    return ("mtext", [label], side, line, 0.5, col, size, font)


def _plot_titles(page, args, fn):
    if any(_arg(args, k) is not MISSING for k in _TITLE_STYLE):
        for name, label in (("main", page.main), ("xlab", page.xlab), ("ylab", page.ylab)):
            if label:
                page.items.append(_title_item(args, fn, name, label))
        page.main = page.main and ""
        page.xlab = page.xlab and ""
        page.ylab = page.ylab and ""
    sub = _string1(_arg(args, "sub"), fn + "(sub =)")
    if sub:
        page.items.append(_title_item(args, fn, "sub", sub))


# Helvetica's pair adjustments in thousandths of an em: strwidth(ab) - strwidth(a) - strwidth(b) at 12 points on
# R 4.5.3's pdf(), for all 95 x 95 pairs of printable ASCII; the 183 that aren't 0
_KERN = {}
for _delta, _pairs in (
        (-180, "P,"),
        (-160, "L'"),
        (-150, "F,F."),
        (-140, "Y,Y.LYYaYeYo"),
        (-125, "V,V."),
        (-120, "T,T.PATAATTaTeToTrTuTwTy"),
        (-110, "YALTLVYu"),
        (-100, "y,AY"),
        (-90, "DY"),
        (-85, "YO"),
        (-80, "W,v,W.FAVAVeVo"),
        (-70, "D,AVDVLWOYVaVu"),
        (-60, "w,Y:Y;OX"),
        (-57, "''"),
        (-50, "r,r.WAKOAUOVRVAWRYFa'dPePo'rKy"),
        (-40, "O,U,b,o,b.o.V:V;DAUAVGTOVOOTRUDWPaWaKeKoAvAwAy"),
        (-35, "p,p."),
        (-30, "C,J,f,J.f.ACAGAOAQRTOWRWfaFeWefexeFoWofoAuKuWuevexoxLyayhyoypy"),
        (-25, "vavevo"),
        (-20, "B,S,T:T;JAOAROWOJayakeyeYiblkoyoJubuavbvnvawewWybyey"),
        (-15, "c,e,s,e.s.wazezoovowmyny"),
        (-10, "BUQUrabbwewomunu"),
        (15, "rirkrlru"),
        (25, "rmrn"),
        (30, "r:r;rprvry"),
        (40, "rt"),
):
    for _i in range(0, len(_pairs), 2):
        _KERN[_pairs[_i:_i + 2]] = _delta


def axis(sess, call, args):
    """axis(side, at, labels): an axis on one side, its line, ticks and labels; its value is the tick positions,
    invisibly (NULL for none)."""
    _only(args, ("side", "at", "labels", "las", "tick", "line", "col", "col.axis", "cex.axis"), "axis")
    page = _current(sess, call)
    if _arg(args, "side") in (MISSING, NULL):
        raise NotSupported("axis() without side")
    side = _side(sess, call, _one(_arg(args, "side"), "axis(side =)", None))
    if side not in (1, 2, 3, 4):
        raise RError("invalid axis number %d" % (-2147483648 if side is None else side), call)
    # (its colour checked as R checks it; a style other than R's default isn't drawn yet: refused, never ignored)
    _colour(_arg(args, "col"), "axis", fmt.deparse(call), ["axis"])
    for n in ("col", "las", "tick", "line", "col.axis", "cex.axis"):
        if _arg(args, n) not in (MISSING, NULL):
            raise NotSupported("axis(%s =)" % n)
    lo, hi = (page.usr[0], page.usr[1]) if side in (1, 3) else (page.usr[2], page.usr[3])
    axis_name = "x" if side in (1, 3) else "y"
    at = _arg(args, "at")
    if at in (MISSING, NULL):
        if lo > hi:
            # (R's default ticks in a reversed window (par(usr = c(4, 1, 4, 1)): 2 and 2, R 4.5.3) aren't modelled
            # yet, as plot()'s reversed limits aren't: refused, never the ticks of the window put in order)
            raise NotSupported("axis() without at in a reversed window")
        ticks = _axis_values(lo, hi, True, True)[1] if axis_name in page.log else _ticks(lo, hi)
        value = ticks
    else:
        # (R's value: the positions sorted, NA and NaN last in their order; only finite ones are drawn, and with
        # none finite R's error)
        raw = _numbers(at, "axis(at =)")
        ordered = sorted(e for e in raw if e is not None and e == e)
        value = ordered + [e for e in raw if e is None or e != e]
        ticks = [e for e in ordered if abs(e) != math.inf]
        if raw and not ticks:
            raise RError("no locations are finite", call)
    labels = _arg(args, "labels")
    if labels in (MISSING, NULL) or isinstance(labels, (RVector, RList)) and not labels.data:
        # (labels of length 0 are the ticks' own numbers, R 4.5.3)
        words = _tick_labels(ticks) if ticks else []
    elif isinstance(labels, RVector) and labels.type == "logical":
        # (its first value decides for all ticks: TRUE draws them; R 4.5.3)
        words = _tick_labels(ticks) if ticks and labels.data[0] else [""] * len(ticks)
    elif at in (MISSING, NULL):
        raise RError("'labels' is supplied and not 'at'", call)
    else:
        words = _strings(labels, "axis(labels =)", na=None)
        if len(words) != len(value):
            raise RError("'at' and 'labels' lengths differ, %d != %d" % (len(value), len(words)), call)
        # (each label with its position, as given; drawn in the positions' order)
        pairs = sorted(((e, w) for e, w in zip(raw, words) if e is not None and e == e and abs(e) != math.inf),
                       key=lambda p: p[0])
        words = [w for _, w in pairs]
    if axis_name in page.log:
        ticks = _logged(ticks, axis_name, page.log)
        if None in ticks:
            raise NotSupported("axis() with nonpositive logarithmic ticks")
    # (drawn: the ticks inside the window, with their labels (formatted with the others, R 4.5.3: at = c(0.5, 2, 3)
    # labels 2.0 and 3.0); the line from the lowest position to the highest, clipped to the window)
    wlo, whi = min(lo, hi), max(lo, hi)
    # (?axis: ticks inside the plot region, up to a tolerance for rounding error. R 4.5.3's PDF output has a given tick
    # that is outside by 1.192e-7 of the window's width and none at 1.193e-7, on either side, for windows 0 .. 10,
    # -5 .. 1 and 100 .. 110: 2^-23, 1.19209e-7. test/rill-graphics)
    fuzz = (whi - wlo) * 2.0 ** -23 if math.isfinite(whi - wlo) else 0.0
    extent = None
    if ticks and min(ticks) <= whi + fuzz and max(ticks) >= wlo - fuzz:
        extent = (max(min(ticks), wlo), min(max(ticks), whi))
    kept = [(t, w) for t, w in zip(ticks, words) if wlo - fuzz <= t <= whi + fuzz]
    _add(sess, page, ("axis", side, [t for t, _ in kept], [w for _, w in kept], extent))
    sess.visible = False
    return _dv(*value) if value else NULL


_BTY = ("o", "l", "7", "c", "u", "]", "n")


def box(sess, call, args):
    """box(): the box around the plot (drawn with the axes; drawn again, as R does, where they weren't)."""
    _only(args, ("which", "bty", "lty", "col"), "box")
    page = _current(sess, call)
    which = _arg(args, "which")
    if which not in (MISSING, NULL):
        w = _string1(which, "box(which =)")
        if w is None or not any(k.startswith(w) for k in ("plot", "figure", "inner", "outer")) or w == "":
            raise RError("invalid 'which' argument", call)
        if not "plot".startswith(w):
            raise NotSupported("box(which =) other than \"plot\"")
    bty = _arg(args, "bty")
    if bty not in (MISSING, NULL):
        b = _string1(bty, "box(bty =)")
        if b not in _BTY:
            raise RError("invalid value specified for graphical parameter \"bty\"", call)
        if b != "o":
            raise NotSupported("box(bty =) other than \"o\"")
    _colour(_arg(args, "col"), "box", fmt.deparse(call), ["box"])
    for n in ("col", "lty"):
        if _arg(args, n) not in (MISSING, NULL):
            raise NotSupported("box(%s =)" % n)
    return _drawn(sess, page, ("box",))


def _four(args, names, fn):
    vals = [_numbers(_arg(args, n), "%s(%s =)" % (fn, n)) if _arg(args, n) not in (MISSING, NULL) else None
            for n in names]
    return vals


def _lwd(args, fn):
    lwd = _number1(_arg(args, "lwd"), "%s(lwd =)" % fn, 1.0)
    if not (lwd == lwd and 0 <= lwd < 1e5):
        raise NotSupported("%s(lwd =) other than a number from 0 to 1e5" % fn)
    return lwd


def segments(sess, call, args):
    """segments(x0, y0, x1, y1): line segments, each from (x0, y0) to (x1, y1) (x1 and y1 default to x0 and y0)."""
    _only(args, ("x0", "y0", "x1", "y1", "col", "lwd"), "segments")
    page = _current(sess, call)
    quads = _pairs(args, "segments", call)
    col = _plain_col(args, "segments", fmt.deparse(call), ["segments"])
    return _drawn(sess, page, ("segments", quads, col, 0, _lwd(args, "segments"), 0.0, 0.0))


def arrows(sess, call, args):
    """arrows(x0, y0, x1, y1): arrows from (x0, y0) to (x1, y1), heads as code says (0 none, 1 at the start, 2 at
    the end, 3 both)."""
    _only(args, ("x0", "y0", "x1", "y1", "col", "lwd", "length", "angle", "code"), "arrows")
    page = _current(sess, call)
    # (code coerced to an integer as R does: truncated toward 0 (2.5 is 2, -0.5 is 0); NA and NaN are NA; a value
    # outside the integer range is NA with R's coercion warning; then it must be 0 to 3, R 4.5.3 a black box)
    code = _one(_arg(args, "code"), "arrows(code =)", 2.0)
    if code is not None and code == code and not abs(code) < 2 ** 31:
        sess.warn("NAs introduced by coercion to integer range", call)
        code = None
    if code is None or code != code or not 0 <= int(code) <= 3:
        raise RError("invalid arrow head specification", call)
    code = int(code)
    length = _one(_arg(args, "length"), "arrows(length =)", 0.25)
    if length is None or length != length or length == math.inf or length < 0:
        raise RError("invalid arrow head length", call)
    angle = _one(_arg(args, "angle"), "arrows(angle =)", 30.0)
    if angle is None or not math.isfinite(angle):
        raise RError("invalid arrow head angle", call)
    quads = _pairs(args, "arrows", call)
    col = _plain_col(args, "arrows", fmt.deparse(call), ["arrows"])
    lwd = _lwd(args, "arrows")
    if not length:
        code = 0  # (no heads and no warning, however short the arrow: R 4.5.3)
    if code:
        # (?arrows, Details: no heads, with a warning, on an arrow shorter than 1/1000 inch, whose direction rounding
        # can hide; its shaft is drawn, a dot. R 4.5.3 warns at 0.000999 inch and not at 0.001001, in one plot
        # (graphics/test_10 arrows-shortest), in par(mfrow =)'s and with wide margins. Inches on the plot region)
        sx, sy = page.usr[1] - page.usr[0], page.usr[3] - page.usr[2]
        long = [math.hypot((q[2] - q[0]) / sx * page.pin[0], (q[3] - q[1]) / sy * page.pin[1]) > 1e-3 for q in quads]
        if not all(long):
            # (one warning for each, R 4.5.3)
            for _ in range(long.count(False)):
                sess.warn("zero-length arrow is of indeterminate angle and so skipped", call)
            _drawn(sess, page, ("segments", [q for q, k in zip(quads, long) if not k], col, 0, lwd, 0.0, 0.0))
            quads = [q for q, k in zip(quads, long) if k]
            if not quads:
                return NULL
    return _drawn(sess, page, ("segments", quads, col, code, lwd, length, angle))


def _one(v, what, default):
    """One number (NA as None), a logical read as 0 or 1; the default when not given."""
    if v is MISSING or v is NULL:
        return default
    vals = _numbers(v, what)
    if len(vals) != 1:
        raise NotSupported("%s other than one value" % what)
    return vals[0]


def _pairs(args, fn, call):
    """The segments' (x0, y0, x1, y1), recycled; one with a missing or infinite end isn't drawn, as R's."""
    x0, y0, x1, y1 = _four(args, ("x0", "y0", "x1", "y1"), fn)
    if x0 is None:
        raise RError("argument \"x0\" is missing, with no default", call)
    if y0 is None:
        y0 = [None] * len(x0)
    x1 = x0 if x1 is None else x1
    y1 = y0 if y1 is None else y1
    lens = [len(x0), len(y0), len(x1), len(y1)]
    if 0 in lens and any(lens):
        raise RError("cannot mix zero-length and non-zero-length coordinates", call)
    n = max(lens) if all(lens) else 0
    out = []
    for i in range(n):
        q = (x0[i % len(x0)], y0[i % len(y0)], x1[i % len(x1)], y1[i % len(y1)])
        if all(e is not None and math.isfinite(e) for e in q):
            out.append(q)
    return out


def _border(args, fn, call):
    """border: a stroke colour; NA, FALSE or 0 none ("none"); TRUE or not given the page's ink (None)."""
    v = _arg(args, "border")
    if v is MISSING or v is NULL:
        return None
    if isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1:
        return None if v.data[0] is True else "none"
    if isinstance(v, RVector) and len(v.data) == 1 and v.data[0] is None:
        return "none"
    return _colour(v, fn, fmt.deparse(call), [fn])


def polygon(sess, call, args):
    """polygon(x, y): a polygon through the points; an NA point separates one polygon from the next."""
    _only(args, ("x", "y", "col", "border"), "polygon")
    page = _current(sess, call)
    xs, ys, _ = _xy(sess, call, [("x", _arg(args, "x")), ("y", _arg(args, "y"))], "polygon", "polygon", ["polygon"])
    fill = _plain_col(args, "polygon", fmt.deparse(call), ["polygon"]) if _arg(args, "col") not in (MISSING, NULL) else None
    return _drawn(sess, page, ("polygon", xs, ys, fill, _border(args, "polygon", call)))


# ------------------------------------------------------------------ curve() and plot() of a function

def curve(sess, call, args):
    """curve(expr, from, to, n, add): expr, an expression in x or a function's name, at n points from `from` to
    `to`; a new plot, or lines on the current one (add = TRUE). Its value is list(x, y), invisibly."""
    vals = []
    expr = None
    for name, v in args:
        if name == "expr":
            expr = v.expr
        elif name in ("from", "to", "n", "add", "type", "xlab", "ylab", "main", "col", "lwd", "xlim", "ylim"):
            vals.append((name, v))
        elif name is not None and v is not MISSING:
            raise NotSupported("curve(%s =)" % name)
    return _curve(sess, call, expr, vals, None)


def _mentions(e, name):
    """Whether the expression uses the variable `name`. A function that is called isn't one: x(2) and (x)(2) don't use
    x, x(x) does; nor is a default of a function's own argument (graphics/test_14 curve-expression-without-x)."""
    if isinstance(e, Sym):
        return e.name == name
    return isinstance(e, Lang) and any(_mentions(v, name) for _, v in e.args)


def _seq_error(message):
    # (the two messages R 4.5.3 has for n, under curve: test_2 curve-n-coerced)
    return _error(message, None, ["curve"])


def _curve_add(sess, call, v):
    """curve()'s add: True, False, or "na" for anything else (R 4.5.3: NULL, 1, 0, "TRUE", c(TRUE, FALSE) and list(TRUE) are
    all taken as NA; names, a dim or a class don't count: graphics/test_14 curve-add-kinds, curve-add-attributes)."""
    add = "na"
    if v is MISSING:
        add = False
    elif isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None:
        add = v.data[0]
    if add is not False and not getattr(sess, "graphics_open", False):
        # (?curve: "Taken as FALSE (with a warning if a different value is supplied) if no graphics device is open")
        sess.warn("'add' will be ignored as there is no existing plot", call)
        return False
    return add


def _curve_whole(lo, hi, n):
    """Whether curve()'s x is integer: R 4.5.3 gives integers for no points; for one, when `from` is whole; for more,
    when `from` and the step are; and only where neither end is past 2147483647 (graphics/test_14 curve-integer-x)."""
    if n == 0:
        return True
    top = 2147483647
    if min(lo, hi) == -top - 1 and max(lo, hi) <= top:
        raise NotSupported("curve() from or to -2147483648")  # (R has NA there)
    return max(abs(lo), abs(hi)) <= top and lo == int(lo) and (n == 1 or (hi - lo) % (n - 1) == 0)


def _curve(sess, call, expr, args, fn_value, label=None):
    """curve() of expr, or of the function fn_value. args: the other arguments, evaluated when R comes to them: add, ylab,
    from, to (xlim before to when it is wanted for from, after to when only for to), n, then expr at the points
    (graphics/test_14 curve-order, curve-order-limits, curve-order-stops). label: the y label without ylab."""
    if fn_value is None and not isinstance(expr, Sym) and not _mentions(expr, "x"):
        # (before any argument is evaluated: curve-order-stops)
        raise RError("'expr' must be a function, or a call or an expression containing 'x'", call)
    add = _curve_add(sess, call, _arg(_read(sess, args, "add"), "add"))
    _read(sess, args, "ylab")
    ends = []
    for i, name in enumerate(("from", "to")):
        v = _arg(_read(sess, args, name), name)
        if v not in (MISSING, NULL):
            end = _one(v, "curve(%s =)" % name, None)
            ends.append(math.nan if end is None else end)
            continue
        # (?curve: "it defaults to the corresponding element of xlim if that is not NULL"; an element that isn't there, or
        # isn't a number, is the seq error below, with the plot before kept: test_14 curve-limits-bad)
        v = _arg(_read(sess, args, "xlim"), "xlim")
        if v in (MISSING, NULL):
            ends.append(None)
        else:
            lim = _numbers(v, "curve(xlim =)")
            ends.append(math.nan if len(lim) <= i or lim[i] is None else lim[i])
    lo, hi = ends
    if add is not False and None in ends:
        page = _page(sess)
        if page is not None and page.log:
            raise NotSupported("curve(add =) on logarithmic axes")
        # (?curve: "taken from the x-limits used for the previous plot": par("usr") without the 4% added at each end
        # (R 4.5.3: plot(c(0, 10), ...); curve(sqrt, add = TRUE) runs from 0 to 10). A device without a plot has a
        # window too: test_14 curve-device-without-plot)
        usr = sess.graphics_usr if page is None else page.usr
        trim = (usr[1] - usr[0]) * 0.04 / 1.08
        lo = usr[0] + trim if lo is None else lo
        hi = usr[1] - trim if hi is None else hi
    # (?curve: "the defaults are (0, 1)")
    lo = 0.0 if lo is None else lo
    hi = 1.0 if hi is None else hi
    n = _arg(_read(sess, args, "n"), "n")
    if n is NULL:
        raise NotSupported("curve(n = NULL)")  # (R has points 1 apart then)
    n = _one(n, "curve(n =)", 101.0)
    # (n's errors before those of from and to: test_14 curve-which-error)
    if n is None or not math.isfinite(n):
        raise _seq_error("'length.out' must be a finite number")
    if n <= -0.5:
        # (-0.4999999 is no points, -0.5 this error: test_14 curve-n-near-zero)
        raise _seq_error("'length.out' must be a non-negative number")
    for v, which in ((lo, "from"), (hi, "to")):
        # (not looked at for no points: test_14 curve-n-zero-ends)
        if n > 0 and not math.isfinite(v):
            raise _seq_error("'%s' must be a finite number" % which)
    # (rounded up: n = 2.5 is 3 points, 1e-9 is 1, R 4.5.3)
    n = int(math.ceil(n))
    if n > 2 ** 31 - 1:
        raise NotSupported("curve(n =) past the integer range")
    whole = _curve_whole(lo, hi, n)
    reservation = mem.reserve(n, "double", (n, "double"), (2 * n, "double"))
    if fn_value is None and isinstance(expr, Sym):
        # (a name: the function it names, called on x (curve(sin), curve(f)), found as R finds a function, past
        # bindings that aren't functions; a name that names none is "could not find function", R 4.5.3)
        from .values import RClosure, RBuiltin
        try:
            f = sess.callback_function(RVector("character", [expr.name]), call)
        except (RError, NotSupported):
            f = None
        if isinstance(f, (RClosure, RBuiltin)):
            fn_value = f
        else:
            from .values import Lang, sym
            err = RError('could not find function "%s"' % expr.name, Lang(sym(expr.name), [(None, sym("x"))]))
            err.frames = ["curve"]
            raise err
    if label is None and expr is not None:
        label = fmt.deparse(expr) + ("(x)" if isinstance(expr, Sym) else "")
    frames = ["curve"]

    def run():
      # (its n points, their values and pairs reserved before anything is built (§8.5), inside the generator, so
      # an error or a Stop anywhere after gives them back)
      with reservation:
        if n < 2:
            xs = [lo][:n]
        else:
            # (n equally spaced points, as ?curve: from + i * by, by = (to - from) / (n - 1), the last one
            # `to`; when to - from overflows, by halves, so a finite interval's points stay finite: R 4.5.3, a black
            # box, digit for digit)
            n1 = n - 1
            by = (hi - lo) / n1
            if math.isfinite(by) or not (math.isfinite(lo) and math.isfinite(hi)):
                xs = [lo + i * by for i in range(n)]
            else:
                half = (hi / 2 - lo / 2) / n1
                xs = [2 * (lo / 2 + i * half) for i in range(n)]
                xs[0] = lo
            xs[-1] = hi
        xv = RVector("integer", [int(v) for v in xs]) if whole else RVector("double", xs)
        if fn_value is not None:
            from .eval import Callback
            # (R calls it as f(x): curve(cbind) has a column "x", R 4.5.3)
            y = yield Callback.call(fn_value, [(None, xv)], written=(Sym("x"),))
        else:
            sess.scopes.append(({"x": xv}, len(sess.stacks)))
            try:
                y = sess.evaluate(expr)
            finally:
                sess.scopes.pop()
        ys = _numbers(y, "curve() of this kind of value")
        if len(ys) != n:
            raise RError("'expr' did not evaluate to an object of length 'n'", call)
        _refuse_own_inside(sess, "lines" if add is True else "plot", xv)
        if add is True:
            # (type first, a bad one being the error also without a plot; then col and lwd; then the others, which R
            # evaluates and doesn't use, xlab and xlim excepted; then the plot is looked for: test_14 curve-add-order)
            t = _type(_read(sess, args, "type"), "l", "curve", None, frames)
            _read(sess, args, "col", "lwd")
            _read_given(sess, args, ("main", "ylim"))
            page = _started(sess, frames=frames)
            drawn = _style([a for a in args if a[0] in ("col", "lwd")], "curve", None, frames)
            if t != "n" and _arg(args, "col") is not NULL:
                if page.log:
                    raise NotSupported("curve(add =) on logarithmic axes")
                _add(sess, page, ("xy", list(zip(xs, ys)), t, drawn))
        else:
            xlab = _string1(_arg(_read(sess, args, "xlab"), "xlab"), "curve(xlab =)")
            ylab = _string1(_arg(args, "ylab"), "curve(ylab =)")
            if ylab is None and label is None:
                raise NotSupported("plot() of a function's value without ylab")
            _new_plot(sess, args, xs, ys, "", "x" if xlab is None else xlab, label if ylab is None else ylab, "curve", "l",
                      frames)
        sess.visible = False
        # (y as the expression gave it: its type and names kept, as R's)
        return RList([xv, y], {"names": _cv("x", "y")})

    from .eval import Callback
    return Callback(run(), preserve_visibility=True)


# ------------------------------------------------------------------ rendering the annotations

def _annotation_prims(G, item, page):
    x0, x1, y0, y1 = page.usr0
    # (a line's height in pixels: par("csi") (0.2 inch at cex 1) times mex, when the plot started)
    lh = page.line_in * _PX_PER_IN
    lh = lh if math.isfinite(lh) else float(_SIZE)
    kind = item[0]
    if kind == "text":
        _, pts, adj, cex, col = item[:5]
        vadj = item[5] if len(item) > 5 else 0.5
        align = "left" if adj <= 0.25 else "right" if adj >= 0.75 else "center"
        if vadj != 0.5:
            return [_AdjText(s, x, y, vadj, color=col, fontsize=_TEXT_PX * page.cex * cex, horizontal_alignment=align,
                             no_bbox=True) for x, y, s in pts if x is not None and y is not None]
        return [G.Text(s, x, y, color=col, fontsize=_TEXT_PX * page.cex * cex, horizontal_alignment=align, no_bbox=True)
                for x, y, s in pts if x is not None and y is not None]
    if kind == "mtext":
        _, words, side, line, adj, col = item[:6]
        # (a title's size is a multiple of par("cex"), mtext()'s isn't: ?mtext)
        size, font = (page.cex * item[6], item[7]) if len(item) > 6 else (1, 1)
        align = "left" if adj <= 0.25 else "right" if adj >= 0.75 else "center"
        return [_MarginText(s, side, line, lh, adj=adj, color=col, fontsize=_TEXT_PX * size, font=font,
                            horizontal_alignment=align)
                for s in words if s is not None]
    if kind == "axis":
        _, side, ticks, words, extent = item
        return [_Axis(side, ticks, words, lh, extent, _TEXT_PX * page.cex)]
    if kind == "names":
        # (the names under bars: R 4.5.3 draws no line and no ticks with them, ?barplot, axis.lty)
        _, side, at, words = item
        return [_Axis(side, at, words, lh, fontsize=_TEXT_PX * page.cex, words_only=True)] if words else []
    if kind == "box":
        return [_Box()]
    if kind == "segments":
        _, quads, col, code, lwd, length, angle = item
        width = _stroke(lwd)
        if not quads:
            return []
        if code == 0:
            return [G.Segments([((a, b), (c, d)) for a, b, c, d in quads], color=col or "currentColor", thickness=width)]
        return [_Arrows(quads, code, length * _PX_PER_IN, angle, col, width)]
    if kind == "rect":
        _, boxes, fill, border = item[:4]
        if not boxes:
            return []
        corners = [(min(l, r), min(b, t), abs(r - l), abs(t - b)) for l, b, r, t in boxes]
        colours = dict(color=fill or "none", edgecolor=border or "currentColor")
        # (barplot()'s bars carry their figure's place too: they aren't cut at the plot region)
        return [_Bars(corners, item[4], **colours) if len(item) > 4 else G.Rects(corners, **colours)]
    if kind == "polygon":
        _, xs, ys, fill, border = item
        out, run = [], []
        # (an NA or NaN point ends one polygon and starts the next, as R draws them)
        for x, y in list(zip(xs, ys)) + [(None, None)]:
            if x is None or y is None or x != x or y != y:
                if run:
                    out.append(G.Polygon([p[0] for p in run], [p[1] for p in run], color=fill or "none",
                                         fill=fill is not None, edgecolor=None if border == "none" else border or "currentColor"))
                run = []
            else:
                run.append((x, y))
        return out
    return []


# ------------------------------------------------------------------ hist(), barplot(), boxplot()


def _plain_numbers(v, what):
    """A numeric vector's values (None for NA), refusing anything with attributes other than names and dim."""
    if not isinstance(v, RVector) or v.type not in ("logical", "integer", "double"):
        raise NotSupported("%s of this kind of value" % what)
    from .factors import is_factor
    if is_factor(v):
        raise NotSupported("%s of a factor" % what)
    return [None if e is None else float(e) for e in v.data]


def _dbl(values, attrs=None):
    return RVector("double", list(values), attrs)


def _named_list(pairs, cls=None):
    attrs = {"names": RVector("character", [n for n, _ in pairs])}
    if cls is not None:
        attrs["class"] = RVector("character", [cls])
    return RList([v for _, v in pairs], attrs)


def _fills(args, fn, call, n):
    """col for n shapes: one fill each, recycled; None where R's default (no fill) applies."""
    v = _arg(args, "col")
    if v is MISSING or v is NULL:
        return [None] * n
    if not isinstance(v, RVector) or not v.data:
        raise NotSupported("%s(col =) of this kind of value" % fn)
    text = fmt.deparse(call)
    cols = [_colour(RVector(v.type, [e]), fn, text, [fn]) for e in v.data]
    return [cols[i % len(cols)] for i in range(n)]


def _bars_page(sess, args, usr, xlab, ylab, main, fn):
    page = Page(usr, xlab, ylab, main)
    _new_page(sess, page)
    return page


def _method_call(name, call):
    """call with the symbol name as its function: the call an error of the method a generic dispatched to shows. A
    new Lang with its own argument list; call itself is unchanged."""
    from .values import written_args
    # the arguments as the caller wrote them, a forwarded `...` kept (values.written_args has the R 4.5.3 example)
    return Lang(sym(name), list(written_args(call)))


def _flag(v, if_text=None, frames=None, call_text=None):
    """v as R's single condition, True or False. The rules are those of `if (v)` in R 4.5.3, a black box; attributes
    (names, dim, a factor's levels) don't count. if_text is unused."""
    if v is not NULL and not (isinstance(v, RList) or isinstance(v, RVector) and v.type in
                              ("logical", "integer", "double", "complex", "character")):
        raise NotSupported(call_text or "this condition")
    # the length is checked before the value: c(NA, TRUE) and list(1, 2) are too long, NULL and list() have length 0
    n = 0 if v is NULL else len(v.data)
    if n == 0:
        raise _error("argument is of length zero", None, frames)
    if n > 1:
        raise _error("the condition has length > 1", None, frames)
    x = v.data[0]
    if v.type == "logical" and x is None:
        # only a logical NA has this message: NA_integer_, NA_real_, NaN and NA_character_ have the one below
        raise _error("missing value where TRUE/FALSE needed", None, frames)
    if v.type == "character":
        # the only strings that count, of those tried: not "t", "tRUE", "1", "" or " TRUE"
        if x in ("TRUE", "true", "T", "True"):
            return True
        if x in ("FALSE", "false", "F", "False"):
            return False
    elif v.type != "list" and x is not None and x == x:
        # a number: nonzero is TRUE (2, -1L, 0.1, Inf, 1i; a factor by its code), 0 and 0i FALSE; x != x is a NaN,
        # also in one part of a complex
        return x != 0
    # any other string, a missing number, and a list of one element, even list(TRUE)
    raise _error("argument is not interpretable as logical", None, frames)


def _yes(args, name, fn, default):
    """An on/off argument: TRUE, FALSE, 1 or 0; anything else is refused, never read as FALSE."""
    v = _arg(args, name)
    if v is MISSING:
        return default
    if isinstance(v, RVector) and v.type in ("logical", "integer", "double") and len(v.data) == 1 \
            and v.data[0] in (True, False):
        return bool(v.data[0])
    raise NotSupported("%s(%s =) other than TRUE or FALSE" % (fn, name))


def _greys(n):
    """gray.colors(n), a matrix's bars (?barplot). ?gray.colors gives the levels: seq(0.3^2.2, 0.9^2.2, length = n)
    ^(1/2.2). A level's byte is 255 times it, rounded to the nearest: R 4.5.3's gray.colors(n) for n = 1 .. 120, every
    colour; adding .49 or taking 254 misses n = 1, .51 n = 24 and 256 n = 3 (test/rill-graphics)."""
    lo, hi = 0.3 ** 2.2, 0.9 ** 2.2
    levels = [(lo + (hi - lo) * (i / (n - 1) if n > 1 else 0.0)) ** (1 / 2.2) for i in range(n)]
    return ["#%02x%02x%02x" % ((int(255 * v + 0.5),) * 3) for v in levels]


# (the arguments of hist() that Rill reads, in the order of ?hist's usage)
_HIST_DRAWING = ("freq", "probability", "col", "border", "main", "xlim", "ylim", "xlab", "ylab")


_HIST_ARGS = ("x", "breaks", "include.lowest", "right", "plot") + _HIST_DRAWING


def _hist_error(message, call):
    e = RError(message, _method_call("hist.default", call))
    e.frames = ["hist", "hist.default"]
    return e


def _hist_auto_breaks(sess, call, v, finite):
    """The breaks for a number of cells, or for Sturges' formula: pretty values over the finite data (?hist: "the
    number is a suggestion only; as the breakpoints will be set to pretty values")."""
    if v is MISSING or v.type == "character":
        # (?hist: "Case is ignored and partial matching is used". Two letters at least, as "s" is also the start of
        # "scott": R 4.5.3 takes "st", "ST" and "sturges" and stops for "s", "S", "", "stx", "sturgess")
        name = "sturges" if v is MISSING else (v.data[0] or "").lower()
        if len(name) < 2 or not "sturges".startswith(name):
            raise NotSupported("hist(breaks =) of an algorithm other than \"Sturges\"")
        # (nclass.Sturges' formula, see pretty.py; only finite values count, R 4.5.3: hist(c(1, 30, 50, 100, NA)) has
        # the breaks 0 50 100 of the four values, five values have 0 20 40 60 80 100. No values: R's error below)
        cells = math.ceil(math.log2(len(finite)) + 1) if finite else 0
    else:
        cells = v.data[0]
    # (R 4.5.3: 1 is accepted, 0.999999999, 0.99, 0.5, 0, -1, NA, NaN and -Inf have this error; Inf is test_3
    # hist-breaks-infinite)
    if cells is None or not math.isfinite(cells) or cells < 1:
        raise _hist_error("invalid number of 'breaks'", call)
    if cells > 1e6:
        # (?hist: "the number is limited to 1e6 (with a warning if it was larger)". R 4.5.3: 1e6 has 1e6
        # cells and no warning, 1000000.001 and 1000001 have the warning and 1e6 cells; 2e6 is test_3
        # hist-breaks-capped)
        sess.warn("'breaks = %g' is too large and set to 1e6" % cells, _method_call("hist.default", call))
        cells = 1e6
    if not finite:
        raise NotSupported("hist() of no finite values with a number of breaks")
    from .pretty import pretty_vector
    # (at least one interval: R 4.5.3's breaks are pretty(range(x), n, min.n = 1)'s for 10 ranges by 5 numbers)
    return pretty_vector(sess, float(min(finite)), float(max(finite)), n=int(cells), min_n=1)


def _hist_given_breaks(v):
    """A vector of breaks, sorted, each with its name (R 4.5.3: breaks = c(a = 4, b = 2, c = 0) gives c b a)."""
    if any(e is None or e != e for e in v.data):
        raise NotSupported("hist(breaks =) with a missing value")
    order = sorted(range(len(v.data)), key=v.data.__getitem__)
    names = v.attrs.get("names") if v.attrs else None
    return RVector(v.type, [v.data[i] for i in order],
                   {"names": RVector("character", [names.data[i] for i in order])} if names else None)


def _hist_tolerance(sess, widths, x, whole):
    """How far past a break a value still counts as on it. ?hist, Details: "A numerical tolerance of 10^{-7} times the
    median bin size (for more than four bins, otherwise the median is substituted) is applied when counting entries on
    the edges of bins." 1e-7 is also its usage's default for fuzz. What takes the median's place for four cells or
    fewer that sentence doesn't make clear: it is read off the recorded cases below."""
    n = len(widths)
    if n > 4:
        # ("more than four bins": the median. test_10 hist-edge-5 for 5 cells, hist-edge-6 for 6, where it is the mean
        # of the middle two; test_3 hist-short-breaks-fuzz, last line. Cells of width 0 count too, R 4.5.3: breaks =
        # c(0, 2, 2, 2, 2, 5, 9) has the tolerance 1e-7)
        s = sorted(widths)
        return 1e-7 * ((s[(n - 1) // 2] + s[n // 2]) / 2)
    if n > 2:
        # (3 or 4 cells: the narrowest one. test_10 hist-edge-3 and hist-edge-ends for 3, hist-edge-4 for 4; test_3
        # hist-short-breaks-fuzz, the line with 4 cells. Those of width 0 are left out, R 4.5.3: breaks =
        # c(0, 2, 2, 5, 9) has the tolerance 2e-7)
        wide = [w for w in widths if w > 0]
        if not wide:
            raise NotSupported("hist(breaks =) of one value repeated")
        return 1e-7 * min(wide)
    # (1 or 2 cells: not a width but the range of the finite data. test_10 hist-edge-1 for 1, hist-edge-2 for 2; test_3
    # hist-short-breaks-fuzz, breaks = c(0, 1, 2))
    if not x:
        _warn_empty(sess)
        return 0.0
    span = max(x) - min(x)
    if whole and span > 2147483647:
        # (past the largest integer R's subtraction gives NA with a warning, R 4.5.3)
        raise NotSupported("hist() of integers this far apart")
    return 1e-7 * span


def _hist_counts(call, x, at, tol):
    """The number of values in each cell, (a, b] and the first [a, b] (?hist, include.lowest): every break is moved
    up by the tolerance, so a value just above it is in the cell on its left, and the first is moved down (test_10
    hist-edge-3 and hist-edge-ends)."""
    import bisect
    first, tops = at[0] - tol, [b + tol for b in at[1:]]
    counts = [0] * len(tops)
    for v in x:
        # (a value on a moved break is still inside: R 4.5.3, breaks 0 .. 0.3 by 0.1, 0.30000001 is counted and the
        # next double isn't)
        i = bisect.bisect_left(tops, v)
        if v < first or i == len(tops):
            raise _hist_error("some 'x' not counted; maybe 'breaks' do not span range of 'x'", call)
        counts[i] += 1
    return counts


def _hist_equidist(widths):
    """Whether the cells between given breaks are equally wide: the widest and the narrowest less than 1e-7 of the mean
    width apart (test_10 hist-equidist; R 4.5.3: with one of three widths 1 + d the limit of d is 1.00000003e-7, so the
    mean, and with two widths off by d in opposite directions 0.5e-7, so the whole spread). NA for infinite widths only
    (test_3 hist-open-ends-equidist)."""
    spread = max(widths) - min(widths)
    # (each width divided first: the sum of large ones could overflow)
    return None if spread != spread else spread < 1e-7 * sum(w / len(widths) for w in widths)


def _hist_checks(args):
    """Refuse the arguments and values of ?hist that aren't implemented."""
    _refuse(args, "hist", ("breaks", "xlim", "probability", "plot"))
    _only(args, _HIST_ARGS, "hist")
    for name in ("include.lowest", "right"):
        if not _yes(args, name, "hist", True):
            raise NotSupported("hist(%s = FALSE)" % name)
    x, breaks = _arg(args, "x"), _arg(args, "breaks")
    for name, v in (("x", x), ("breaks", breaks)):
        if isinstance(v, (RVector, RList)) and v.attrs and "class" in v.attrs:
            raise NotSupported("hist(%s =) of an object with a class" % name)
    if breaks is not MISSING:
        if not isinstance(breaks, RVector) or breaks.type not in ("logical", "integer", "double", "character"):
            raise NotSupported("hist(breaks =) of this kind of value")
        if not breaks.data or len(breaks.data) == 1 and breaks.type == "logical" \
                or len(breaks.data) > 1 and breaks.type == "character":
            raise NotSupported("hist(breaks =) other than numbers or \"Sturges\"")
        if breaks.attrs and set(breaks.attrs) - {"names"}:
            raise NotSupported("hist(breaks =) with these attributes")


def _hist_conflict(args, call):
    """freq and probability both given: they must be opposite (?hist: probability is "an alias for !freq")."""
    if _arg(args, "freq") in (MISSING, NULL) or _arg(args, "probability") is MISSING:
        return
    if _yes(args, "freq", "hist", None) == _yes(args, "probability", "hist", None):
        raise _hist_error("'probability' is an alias for '!freq', however they differ.", call)


def _hist_not(prob, equidist):
    """!probability, the value freq has when only probability is given (?hist: probability is "an alias for !freq"); its
    errors are those of R 4.5.3, for equal and unequal widths."""
    if not isinstance(prob, RVector) or prob.attrs and "class" in prob.attrs or \
            prob.type not in ("logical", "integer", "double", "complex", "character"):
        raise NotSupported("hist(probability =) of this kind of value")
    if len(prob.data) > 1:
        raise _error("'length = %d' in coercion to 'logical(1)'" % len(prob.data))
    v = prob.data[0] if prob.data else None
    if prob.data and (v is None or v != v or prob.type == "character" and v not in _HIST_WORDS):
        raise _error("missing value where TRUE/FALSE needed")
    if not prob.data:
        raise _error("argument is of length zero" if equidist else "missing value where TRUE/FALSE needed")
    return not (_HIST_WORDS[v] if prob.type == "character" else v)


# (the strings probability takes for TRUE and FALSE, R 4.5.3; not "t", "f", "tRUE", "yes", "0", "", " TRUE", "a" or "1")
_HIST_WORDS = {"T": True, "TRUE": True, "true": True, "True": True,
               "F": False, "FALSE": False, "false": False, "False": False}


def _hist_freq(args, equidist):
    """Whether the counts are drawn, not the densities: by default "if and only if breaks are equidistant (and
    probability is not specified)" (?hist)."""
    freq, prob = _arg(args, "freq"), _arg(args, "probability")
    if freq in (MISSING, NULL):
        freq = equidist if prob is MISSING else _hist_not(prob, equidist)
    else:
        if not isinstance(freq, RVector) or freq.type not in ("logical", "integer", "double", "complex") \
                or freq.attrs and "class" in freq.attrs:
            # (R 4.5.3 for "TRUE", "a", character(0), list(TRUE) and a factor, with equal and unequal widths)
            raise _error("invalid 'x' type in 'x && y'")
        if len(freq.data) > 1:
            raise _error("'length = %d' in coercion to 'logical(1)'" % len(freq.data))
        if not equidist and (not freq.data or freq.data[0] is None or freq.data[0] != freq.data[0]):
            # (R 4.5.3 for logical(0), NA, NA_integer_ and NaN then; with equal widths they have _flag's messages:
            # test_3 hist-freq-length-zero for logical(0))
            raise _error("missing value where TRUE/FALSE needed")
        freq = _flag(freq, call_text="hist(freq =)")
    if freq and not equidist:
        # (R draws it with a warning that the areas are wrong)
        raise NotSupported("hist() of the counts with breaks that aren't equidistant")
    return freq


def _hist_label(args, name, default):
    """A title or axis label: ?hist's default when it isn't given, none for NULL."""
    v = _arg(args, name)
    return default if v is MISSING else _string1(v, "hist(%s =)" % name) or ""


def _hist_usr(args, at, heights):
    """The plot's window, 4% wider than its limits at each end (_window): xlim = range(breaks) (?hist), and ylim from
    0 to the highest bar (R 4.5.3: par("usr") after hist(1:3) is 0.92 3.08 -0.04 1.04)."""
    xlim, ylim = _limits(args, "hist", (("xlim", "x"), ("ylim", "y")))
    return (*_window(xlim, at, "x"), *_window(ylim, [0.0, *heights], "y"))


def _hist_bars(args, call, at, heights):
    """The bars as page items, each from one break to the next and from 0 to its height: one item for bars of one
    colour, else one a bar (col goes over the bars, again from its first, R 4.5.3's pdf())."""
    boxes = [(at[i], 0.0, at[i + 1], h) for i, h in enumerate(heights)]
    # (?hist: col = "lightgray", which R 4.5.3's pdf() fills as 0.827 of white, 211 of 255; NULL fills nothing)
    fills = ["#d3d3d3"] if _arg(args, "col") is MISSING else _fills(args, "hist", call, len(boxes))
    try:
        border = _border(args, "hist", call)
    except NotSupported as e:
        # (_border reads border as a colour, and _colour's refusals name col)
        raise NotSupported(e.what.replace("(col =", "(border =")) from None
    if len(set(fills)) == 1:
        return [("rect", boxes, fills[0], border)]
    return [("rect", [box], fill, border) for box, fill in zip(boxes, fills)]


def _hist_axes(page, freq):
    """No box, and each axis's line only from its first tick to its last (R 4.5.3's pdf()). The counts' axis has only
    those of the default ticks that are whole numbers: R 4.5.3 draws 0 1 for a highest count of 1, 0 1 2 for 2 and
    0 1 2 3 for 3, where axTicks(2) has also 0.2, 0.5 ..., and 0 alone for ylim = c(0, 0.5); from 4 on (4 to 25 tried,
    and nine more to 3e5) the ticks are whole anyway. The densities' axis has all of them."""
    ticks = _axis_values(*page.usr[2:], False)[0]
    if freq and len(ticks) > 1:
        # (whole but for the rounding in ticks, where 1 is 1.0000000000000002: they are multiples of a step of 1, 2 or 5
        # times a power of ten, so one that isn't whole is a full step or more away from a whole number)
        half = (ticks[1] - ticks[0]) / 2
        ticks = [float(round(t)) for t in ticks if abs(t - round(t)) < half]
    page.frame = False
    # (the counts' axis as an item, and none of the page's own there)
    page.yaxis = [], []
    if ticks:
        page.items.append(("axis", 2, ticks, _tick_labels(ticks), None))


def _hist_draw(sess, call, args, at, counts, density, equidist, xname):
    if math.inf in at or -math.inf in at:
        raise NotSupported("hist() drawn with an infinite break")
    freq = _hist_freq(args, equidist)
    heights = [float(c) for c in counts] if freq else density
    if not all(map(math.isfinite, heights)):
        raise NotSupported("hist() drawn with a density that isn't finite")
    # (?hist: main = paste("Histogram of", xname), xlab = xname, ylab "Frequency" iff freq is true; otherwise R 4.5.3
    # writes "Density")
    main = _hist_label(args, "main", "Histogram of " + xname)
    xlab = _hist_label(args, "xlab", xname)
    ylab = _hist_label(args, "ylab", "Frequency" if freq else "Density")
    usr = _windowed(sess, lambda: _hist_usr(args, at, heights))
    page = _bars_page(sess, args, usr, xlab, ylab, main or None, "hist")
    _hist_axes(page, freq)
    # (the bars after the page: a colour that isn't one is an error on the new plot, R 4.5.3)
    page.items.extend(_hist_bars(args, call, at, heights))


def _hist_xname(call):
    """x's expression (?hist: xname is "the actual x argument name"). In a call that lapply() and its kin make, the
    argument they write there, X[[i]] (?lapply; graphics/test_10 hist-name-in-lapply)."""
    from .eval import _Literal, argument_expr
    e = _expression(call, "x", _formals("hist"))
    if isinstance(e, _Literal) and e.written is not None:
        return _deparsed(argument_expr(e))
    return _label(call, "x", _formals("hist"))


def hist(sess, call, args):
    """hist(x, breaks, freq, probability, col, border, main, xlim, ylim, xlab, ylab, plot): the counts of x's values
    in the cells between the breaks, drawn as bars unless plot = FALSE (?hist)."""
    _hist_checks(args)
    x, breaks = _arg(args, "x"), _arg(args, "breaks")
    if not isinstance(x, RVector) or x.type not in ("integer", "double"):
        raise _hist_error("'x' must be numeric", call)
    xname = _hist_xname(call)
    with mem.reserve(len(x.data), "double"):
        # (NA, NaN and infinite values are left out of everything, the density's total too, R 4.5.3: hist(c(1, 2, Inf),
        # breaks = 0:2)'s densities are 0.5 0.5)
        finite = [v for v in x.data if v is not None and math.isfinite(v)]
        given = breaks is not MISSING and len(breaks.data) > 1
        if not given:
            breaks = _hist_auto_breaks(sess, call, breaks, finite)
        else:
            with mem.reserve(len(breaks.data), "double", (len(breaks.data), "integer")):
                breaks = _hist_given_breaks(breaks)
        n = len(breaks.data) - 1
        # (for n cells: the results density, mids and counts. Beside them 3 numbers a cell: the breaks as numbers,
        # the widths, and the breaks moved by the tolerance or, before that, the widths sorted. And 5 a cell for the
        # bars: hist() of 200000 cells holds at its peak 120 bytes a cell without drawing and 401 with two colours,
        # one page item a bar, 281 more (CPython's tracemalloc), and 5 numbers are reserved as 320 bytes)
        with mem.reserve(n, "double", (n, "double"), (n, "integer"), (3 * (n + 1), "double"), (5 * n, "double")):
            return _hist_result(sess, call, args, finite, x.type == "integer", breaks, given, xname)


def _hist_result(sess, call, args, x, whole, breaks, given, xname):
    at = [float(b) for b in breaks.data]
    widths = [b - a for a, b in zip(at, at[1:])]
    if any(w != w for w in widths):
        raise NotSupported("hist(breaks =) with an infinite break given twice")
    if breaks.type == "integer" and any(max(w, abs(a + b)) > 2147483647 for w, a, b in zip(widths, at, at[1:])):
        # (R adds and subtracts them as integers: NA with a warning past the largest one, R 4.5.3)
        raise NotSupported("hist() with integer breaks this large")
    # (freq and probability are compared before the data are counted, R 4.5.3)
    _hist_conflict(args, call)
    counts = _hist_counts(call, x, at, _hist_tolerance(sess, widths, x, whole))
    total = len(x)
    # (?hist: the densities times the widths sum to 1, without the tolerance; a cell of width 0 has Inf, or NaN when
    # empty, and no data NaN everywhere, R 4.5.3. The count over (total times width), in this order: with the count
    # divided by the total first, the last digit differed from R's in 36 of 260 random calls; so, in none)
    density = [_ratio(c, total * w) for c, w in zip(counts, widths)]
    # (breaks hist() chose itself are equidistant, whatever rounding does to their differences: R 4.5.3 for no breaks,
    # "Sturges", "stu" and the numbers 1, 3 and 7L, of seven x, their widths up to 7% apart for x near 1e8. The same
    # breaks given as a vector are compared, and those aren't)
    equidist = _hist_equidist(widths) if given else True
    # (half the sum of the two breaks, Inf when that sum overflows, R 4.5.3; a cell's midpoint has the name of its
    # right-hand break: test_3 hist-named-breaks)
    names = breaks.attrs.get("names") if breaks.attrs else None
    mids = _dbl((0.5 * (a + b) for a, b in zip(at, at[1:])),
                {"names": RVector("character", names.data[1:])} if names else None)
    value = _named_list([("breaks", breaks), ("counts", RVector("integer", counts)), ("density", _dbl(density)),
                         ("mids", mids), ("xname", _cv(xname)), ("equidist", _lv(equidist))], "histogram")
    plot = _arg(args, "plot")
    if plot is MISSING or _flag(plot, call_text="hist(plot =)"):
        _hist_draw(sess, call, args, at, counts, density, equidist, xname)
        sess.visible = False
        return value
    # (?hist, plot: "a warning is used if (typically graphical) arguments are specified that only apply to the
    # plot = TRUE case"; its words: test_3 hist-unused-arguments)
    unused = ["\u2018%s\u2019" % k for k in _HIST_DRAWING if _arg(args, k) is not MISSING]
    if unused:
        sess.warn("argument%s %s not made use of" % ("s" if len(unused) > 1 else "", ", ".join(unused)
                                                     + (" are" if len(unused) > 1 else " is")),
                  _method_call("hist.default", call))
    sess.visible = True
    return value


def _formals(name):
    from .base import FORMALS
    return FORMALS[name]


def _value_window(lim, values):
    """par("usr") along the bars' value axis. lim: the user's limits or None; values: the bars' ends (None or NaN
    where missing)."""
    if lim is None:
        ends = [v for v in values if v is not None and v == v]
        if not ends or any(math.isinf(v) for v in ends):
            raise NotSupported("bars without finite values")
        # (each end counts, and so does the point a hundredth as far on the other side of 0: bars up to 3 give -0.03 .. 3,
        # and so do -0.029 and 3, where -0.031 and 3 give -0.031 .. 3; -2 with 0.019 gives -2 .. 0.02, with 0.021
        # -2 .. 0.021. R 4.5.3, and graphics/test_3 barplot-usr, barplot-stacked-usr)
        lo = min(min(ends), -0.01 * max(ends))
        hi = max(max(ends), -0.01 * min(ends))
    else:
        # (the limits as they are, without the 4% other axes add: graphics/test_3 barplot-usr)
        lo, hi = lim
    if lo > hi:
        raise NotSupported("barplot() with reversed limits of the values")
    if lo == hi:
        # (40% of the value to each side, 1 around 0: graphics/test_3 barplot-equal-limits, test_5 factor-zero)
        d = 0.4 * abs(lo) if lo != 0 else 1.0
        lo, hi = lo - d, hi + d
    span = hi - lo
    # (limits of the renderer, not of R, which draws all of these:
    # - a span past the largest double, by which a bar's place is divided (graphics/test_3 barplot-overflow-span);
    # - a span whose fifth, the distance of the ticks (par("lab")'s 5 intervals), underflows
    #   (barplot-subnormal-span): below 1.125 times the smallest normal double, 2.5e-308, where R 4.5.3 warns that it
    #   uses that instead: for barplot(1.23e-307) and not for 1.24e-307;
    # - limits that differ in their last digits only, where the ticks would be rounding noise: 2e-12 as in _window,
    #   but of the limits' own size, so bars of 1e-300 are drawn (_placeable))
    if not math.isfinite(span) or span / 5 < 1.125 * 2.2250738585072014e-308 or span < 2e-12 * max(abs(lo), abs(hi)):
        raise NotSupported("barplot() with this extreme value range")
    return lo, hi


# (the arguments of ?barplot that are drawn; the others are refused by name)
_BARPLOT_ARGS = ("height", "width", "space", "names.arg", "beside", "horiz", "col", "border", "main", "xlab", "ylab",
                 "xlim", "ylim", "plot")


def _bar_plotted(v):
    """barplot(plot =) as TRUE or FALSE, or R's error for it."""
    # (R 4.5.3's messages, which aren't _flag()'s: NULL, strings (also "TRUE") and lists have the first, whatever their
    # length, two values the second, an NA, a NaN and logical(0) the third; other numbers are TRUE unless 0.
    # graphics/test_3 barplot-plot-na, test_6 condition-length-barplot)
    if v is MISSING:
        return True
    if v is NULL or isinstance(v, RList) or isinstance(v, RVector) and v.type == "character":
        raise _error("invalid 'x' type in 'x && y'")
    if not isinstance(v, RVector) or v.type not in ("logical", "integer", "double", "complex"):
        raise NotSupported("barplot(plot =) of this kind of value")
    if len(v.data) > 1:
        raise _error("'length = %d' in coercion to 'logical(1)'" % len(v.data))
    if not v.data or v.data[0] is None or v.data[0] != v.data[0]:
        raise _error("missing value where TRUE/FALSE needed")
    return v.data[0] != 0


def _barplot_error(call, message):
    """R's error for a height or a number of names it can't use, shown with the method's name and the caller's
    arguments (graphics/test_3 barplot-names-count, test_11 barplot-null and barplot-factor)."""
    if not (isinstance(call.fn, Sym) and call.fn.name == "barplot"):
        return _error(message)  # (called by plot() of a factor: R's call isn't one the user wrote)
    e = RError(message, _method_call("barplot.default", call))
    e.frames = ["barplot", "barplot.default"]
    return e


def _bar_heights(v, call):
    """barplot()'s height: (its values, None for NA and NaN; its rows and columns, None for a vector; the bars' or
    columns' own names, or NULL)."""
    from .factors import is_factor
    dims = v.attrs["dim"].data if isinstance(v, RVector) and v.attrs and "dim" in v.attrs else ()
    if v is NULL or isinstance(v, RVector) and (is_factor(v) or len(dims) > 2) or has_class(v, "data.frame"):
        # (R 4.5.3 for NULL, a factor, a data frame and an array of three extents)
        raise _barplot_error(call, "'height' must be a vector or a matrix")
    values = _numbers(v, "barplot(height =)")
    attrs = v.attrs or {}
    if "class" in attrs and attrs["class"].data != ["table"]:
        raise NotSupported("barplot() of an object of class \"%s\"" % attrs["class"].data[0])
    if not values:
        raise NotSupported("barplot() without bars")
    values = [None if e is None or e != e else e for e in values]
    own = attrs.get("names", NULL)
    if dims and isinstance(attrs.get("dimnames"), RList):
        # (?barplot, names.arg: "the column names if it is a matrix". A table or array of one extent is a vector, R
        # 4.5.3: graphics/test_3 barplot-named-and-table)
        own = attrs["dimnames"].data[-1]
    return values, (tuple(dims) if len(dims) == 2 else None), own


def _bar_positions(sess, args, n, shape, beside):
    """The bars' places along their axis, one (left, middle, right) each, None where a width or space is NA."""
    width, space = _arg(args, "width", _dv(1.0)), _arg(args, "space")
    grouped = beside and shape is not None
    # (the lengths are looked at before any copy is made: either may be far longer than the bars)
    count = len(space.data) if isinstance(space, RVector) else 0
    if grouped and count > 2 and count != n:
        raise NotSupported("barplot(space =) of this length")
    if not grouped and count > n:
        raise NotSupported("barplot() with more spaces than bars")
    # (only as many widths as there are bars are used, but every one counts in their average, below)
    given = width.data if isinstance(width, RVector) else []
    widths = _numbers(RVector(width.type, given[:n], width.attrs) if len(given) > n else width, "barplot(width =)")
    # (?barplot, space: "it defaults to c(0,1) if height is a matrix and beside is TRUE, and to 0.2 otherwise")
    spaces = ([0.0, 1.0] if grouped else [0.2]) if space in (MISSING, NULL) else _numbers(space, "barplot(space =)")
    if not widths or not spaces or any(e is not None and not math.isfinite(e) for e in spaces) \
            or any(e is not None and not math.isfinite(e) for e in given):
        raise NotSupported("barplot() with no or infinite widths or spaces")
    if grouped:
        rows, cols = shape
        # (the widths start again in each group, a longer vector's rest unused: graphics/test_3 barplot-beside-widths,
        # and width = 1:4 for two groups of two in R 4.5.3)
        own = [widths[i % len(widths)] for i in range(rows)]
        if len(spaces) == 2:
            # (?barplot: "the first is the space between bars in the same group, and the second the space between the
            # groups"; the first group has the second too)
            spaces = ([spaces[1]] + [spaces[0]] * (rows - 1)) * cols
        elif len(spaces) == 1:
            # (one space: the places of one group only, every group drawn over it. graphics/test_3
            # barplot-beside-one-space)
            n = rows
    else:
        own = [widths[i % len(widths)] for i in range(n)]
    if n % len(spaces):
        # (recycled with R's warning, given twice: graphics/test_3 barplot-space-recycled-warning)
        for _ in range(2):
            sess.warn("longer object length is not a multiple of shorter object length", PLAIN)
    # (?barplot, space: "as a fraction of the average bar width". The average is of width as given, before it is recycled
    # or cut: c(1, 2) for three bars gives spaces of 0.3, graphics/test_3 barplot-width-recycled, and 1:3 for two
    # bars 0.4, R 4.5.3)
    mean = None if any(e is None for e in given) else sum(float(e) for e in given) / len(given)
    out, at = [], 0.0
    for i in range(n):
        s, w = spaces[i % len(spaces)], own[i % len(own)]
        # (an NA is passed on to all later places, R 4.5.3)
        at = None if None in (at, s, w, mean) else at + (s * mean + w)
        out.append((None, None, None) if at is None else (at - w, at - w / 2, at))
    return out


def _bar_ends(values, shape, beside):
    """Each bar's (base, end) on the value axis, None where missing: from 0, or from the end of the one below."""
    if shape is None or beside:
        return [(0.0, v) for v in values]
    out = []
    for j in range(shape[1]):
        at = 0.0
        for v in values[j * shape[0]:(j + 1) * shape[0]]:
            # (a negative part goes back from the last end, not down from 0, and nothing is drawn after an NA in its
            # column: graphics/test_3 barplot-stacked-usr)
            end = None if at is None or v is None else at + v
            out.append((at, end))
            at = end
    return out


def _bar_names(args, own, places, mids, shape, beside, call):
    """The names under the bars: (positions, words), a word None where it is NA and a position None where the bar has
    no place."""
    from .factors import is_factor
    names = _arg(args, "names.arg")
    names = own if names in (MISSING, NULL) else names
    if names is NULL:
        return [], []
    if not isinstance(names, RVector):
        raise NotSupported("barplot(names.arg =) of this kind of value")
    at = [m for _, m, _ in places]
    if shape is None or beside:
        # (the midpoints' matrix: a vector's bars are one column of it)
        cells = mids.data
        rows, cols = mids.attrs["dim"].data
        at = cells
        if len(names.data) == cols != len(cells):
            # (one name for each group, in its middle, ?barplot's colMeans(mp); one for a vector: in the middle of all
            # its bars, graphics/test_8 barplot-names)
            groups = [cells[j * rows:(j + 1) * rows] for j in range(cols)]
            at = [None if None in g else sum(g) / rows for g in groups]
    if len(names.data) != len(at):
        raise _barplot_error(call, "incorrect number of names")
    if is_factor(names):
        levels = names.attrs["levels"].data
        names = RVector("character", [None if k is None else levels[k - 1] for k in names.data])
    if names.type == "logical":
        # (TRUE: the positions themselves as names, those there are; FALSE or NA: none, _shown_names)
        placed = [x for x in at if x is not None]
        shown = dict(zip(placed, _shown_names(names, placed, "barplot(names.arg =)"))) if names.data[0] else {}
        return at, [shown.get(x) for x in at]
    return at, _strings(names, "barplot(names.arg =)", na=None)


def _names_in_figure(sess, usr, positions, words, horiz):
    """The names R draws, as (positions, words): those whose middle is within the figure, its margins included, less
    the ones that would run into the name before. Widths are Helvetica's, as pdf()'s, for ASCII; other characters
    count as 0.6 of the size each, an estimate, so that beside such a name another may be left out than in R."""
    # (R 4.5.3's pdf(): a name with its middle 0.01 point inside the page's left or right edge is drawn, 0.01 outside
    # it isn't; the same with two figures side by side, at the figure's edge)
    k = 1 if horiz else 0
    lo, hi = usr[2 * k], usr[2 * k + 1]
    before = sess.graphics_par["mai"].data[0 if horiz else 1]
    pin, fin = _geometry(sess, "pin").data[k], _geometry(sess, "fin").data[k]
    # (middle in points, 72 to the inch; an NA name isn't there at all, an empty one is, without width: with "" between
    # them it keeps the next name away as a drawn one does. R 4.5.3)
    middles = [(72 * (before + (x - lo) / (hi - lo) * pin), x, w) for x, w in zip(positions, words)
               if x is not None and w is not None]
    # (from the left, or from the bottom, whatever the order given; the first of two at one place. R 4.5.3 with
    # space = -2.5, and with groups drawn over each other)
    middles = sorted((m for m in middles if 0 <= m[0] <= 72 * fin), key=lambda m: m[0])
    # (the size is a whole number of points: _text_width in plots.py)
    cex = sess.graphics_par["cex"].data[0]
    size = math.floor(12 * cex + 0.5)
    # (the widest character, "@", has 1.015 of the size. Names too far apart for any of that length to meet are not
    # measured, which would load plots.py)
    longest = max((len(w) for _, _, w in middles), default=0)
    if all(b[0] - a[0] > (longest * 1.015 + 0.833) * size for a, b in zip(middles, middles[1:])):
        kept = middles
    else:
        from .plots import _text_width
        def width(word):
            # (a name of several lines is as wide as its longest: R 4.5.3)
            out = 0.0
            for line in word.split("\n"):
                plain = "".join(ch for ch in line if " " <= ch <= "~")
                out = max(out, 504 * _text_width(plain, cex) + 0.6 * size * (len(line) - len(plain)))
            return out
        # (a name starts at least the width of an "m", 0.833 of the size, after the end of the last one drawn, else it is
        # left out: R 4.5.3's pdf() leaves it out 0.02 points before that and draws it 0.02 after, at the size the names
        # have there, 12 points in one panel and in 1 x 2, 10 in 2 x 2 and 8 in 3 x 3 and 1 x 3, by par(mfrow =),
        # par(mfcol =) and layout(), for two pairs of names along both axes, in barplot() and boxplot():
        # rill-graphics.test.ts, "names under bars and boxes")
        kept, end = [], -math.inf
        for m in middles:
            half = width(m[2]) / 2
            if m[0] - half - end >= 0.833 * size:
                kept.append(m)
                end = m[0] + half
    kept = [m for m in kept if m[2]]
    return [x for _, x, _ in kept], [w for _, _, w in kept]


def barplot(sess, call, args):
    """barplot(height): bars for a vector, stacked or (beside = TRUE) side by side for a matrix's columns. Its value is
    the bars' midpoints, invisible when they are drawn (?barplot, Value; graphics/test_3)."""
    _only(args, _BARPLOT_ARGS, "barplot")
    _refuse(args, "barplot", ("width",))
    # (plot is checked before height: barplot(NULL, plot = NA) has plot's error, R 4.5.3)
    drawn = _bar_plotted(_arg(args, "plot"))
    height = _arg(args, "height")
    beside, horiz = _yes(args, "beside", "barplot", False), _yes(args, "horiz", "barplot", False)
    main, xlab, ylab = (_string1(_arg(args, k), "barplot(%s =)" % k) for k in ("main", "xlab", "ylab"))
    n = len(height.data) if isinstance(height, RVector) else 0
    # (the midpoints; the heights, the bars' places, ends and rectangles, and their fills)
    with mem.reserve(n, "double", (16 * n, "double"), (n, "character")):
        values, shape, own = _bar_heights(height, call)
        stacked = shape is not None and not beside
        places = _bar_positions(sess, args, shape[1] if stacked else n, shape, beside)
        mids = _dbl([m for _, m, _ in places])
        if not stacked:
            # (a column for a vector, also with beside = TRUE; a column for each group, with matrix()'s warning where one
            # group's places don't fill them: graphics/test_3 barplot-beside-one-space)
            from .mat import matrix
            mids = matrix(sess, PLAIN, [("data", mids), ("ncol", _iv(1 if shape is None else shape[1]))])
        ends = _bar_ends(values, shape, beside)
        # (the range of a stacked bar's ends has its base, 0, in it: a matrix of NA draws an empty plot, a vector of NA
        # has these warnings, without plotting too, and then the window's error. graphics/test_8 barplot-nothing)
        reach = [e for _, e in ends if e is not None] + ([0.0] if stacked else [])
        if not reach and _arg(args, "xlim" if horiz else "ylim") in (MISSING, NULL):
            _warn_empty(sess)
        if not drawn:
            sess.visible = True
            return mids

        for name in ("xlim", "ylim"):
            # (_lim's refusal, before it copies them)
            lim = _arg(args, name)
            if isinstance(lim, RVector) and len(lim.data) > 2:
                raise NotSupported("barplot(%s =) other than two numbers" % name)

        def window():
            # (x's limits are checked before y's, whichever has the values: R 4.5.3 with NA in both)
            usr = ()
            for axis in ("x", "y"):
                lim = _limits(args, "barplot", ((axis + "lim", axis),))[0]
                on_values = (axis == "x") == horiz
                along = reach if on_values else [e for p in places for e in (p[0], p[2])]
                if lim is None and (not along or any(e is None or not math.isfinite(e) for e in along)):
                    # (graphics/test_3 barplot-infinite-height and its horizontal one, test_8 barplot-nothing)
                    raise _error("need finite '%slim' values" % axis)
                if on_values:
                    usr += _value_window(lim, reach)
                    continue
                # (from the first bar's left to the last one's right, 4% more at each end: graphics/test_3 barplot-usr;
                # the least left and the greatest right with a negative width or space, R 4.5.3)
                lo, hi = lim or (min(p[0] for p in places), max(p[2] for p in places))
                if lo > hi:
                    raise NotSupported("barplot() with a reversed %slim" % axis)
                usr += _window((lo, hi), (), axis)
            return usr

        # (colours and names are read before the page is started, so that a refused one leaves no half-drawn page; their
        # R errors come where R has them, below)
        fills = border = colour_error = names = names_error = None
        try:
            fills, border = _bar_fills(args, call, shape), _bar_border(args, call)
        except RError as e:
            colour_error = e
        try:
            names = _bar_names(args, own, places, mids, shape, beside, call)
        except RError as e:
            names_error = e
        # (the window left by an error: 0 to 1 along the values, with 4% more along the bars. graphics/test_8
        # failed-window)
        usr = _windowed(sess, window, (0.0, 1.0, -0.04, 1.04) if horiz else (-0.04, 1.04, 0.0, 1.0))
        page = _bars_page(sess, args, usr, xlab or "", ylab or "", main, "barplot")
        # (R draws no box around the bars, and no numbers along them: the names are an item of their own, below)
        page.frame = False
        page.xaxis, page.yaxis = (None, ([], [])) if horiz else (([], []), None)
        # (the page is started by now: an invalid colour's error leaves its window, R 4.5.3)
        if colour_error is not None:
            raise _error(colour_error.message)
        rows = shape[0] if stacked else 1
        fig = tuple(_geometry(sess, "fig").data)
        for i, (base, end) in enumerate(ends):
            if base is None or end is None or not (math.isfinite(base) and math.isfinite(end)):
                continue  # (not drawn: c(Inf, 1) with ylim = c(0, 5) has its second bar only, R 4.5.3)
            left, _, right = places[i // rows if stacked else i % len(places)]
            if left is None:
                continue  # (no place, after an NA width or space, with limits given: R 4.5.3 draws the others)
            # (a stacked bar's colours start again at each column's foot; side by side they go on over all bars, R 4.5.3
            # and test/rill-graphics)
            fill = fills[(i % rows if stacked else i) % len(fills)]
            box = (base, left, end, right) if horiz else (left, base, right, end)
            _add(sess, page, ("rect", [box], fill, border, fig))
        # (the bars are there when the names' number is wrong: graphics/test_8 failed-window)
        if names_error is not None:
            raise names_error
        if names[0] and all(x is None for x in names[0]):
            # (R 4.5.3 with width = NA and xlim = c(0, 3): also when every name is empty or NA)
            raise _error("no locations are finite")
        names = _names_in_figure(sess, usr, *names, horiz)
        _add(sess, page, ("names", 2 if horiz else 1, *names))
    sess.visible = False
    return mids


def _bar_border(args, call):
    v = _arg(args, "border")
    if isinstance(v, RVector) and len(v.data) != 1:
        raise NotSupported("barplot(border =) other than one colour")
    return _border(args, "barplot", call)


def _bar_fills(args, call, shape):
    """The colours of barplot()'s bars, to be recycled; None for a bar without fill."""
    v = _arg(args, "col")
    count = len(v.data) if isinstance(v, RVector) else 1
    if v is MISSING or v is NULL:
        # (?barplot, col: "grey" for a vector, "a gamma-corrected grey palette if height is a matrix": one for each row,
        # also for a matrix of one row, R 4.5.3)
        return ["#BEBEBE"] if shape is None else _greys(shape[0])
    # (every colour is read, also the ones past the last bar: R 4.5.3 stops at an invalid one there)
    with mem.reserve(count, "character"):
        if isinstance(v, RVector) and v.data and any(e is None for e in v.data):
            # (an NA is a bar without fill, R 4.5.3)
            return [None if e is None else _fills([("col", RVector(v.type, [e]))], "barplot", call, 1)[0]
                    for e in v.data]
        return _fills(args, "barplot", call, count)


# (boxplot.default's own arguments, ?boxplot's usage. Any other named argument leaves the groups without names, _box_groups)
_BOX_FORMALS = ("x", "range", "width", "varwidth", "notch", "outline", "names", "plot", "border", "col", "log", "pars",
                "ann", "horizontal", "add", "at")

# (what _boxplot and _draw_boxes read)
_BOX_DRAWN = ("range", "notch", "outline", "names", "plot", "border", "col", "log", "horizontal", "add", "at",
              "main", "xlab", "ylab", "xlim", "ylim")
# (arguments that can only be given as what they are by default: ?boxplot's usage has varwidth = FALSE and ann = !add,
# whose TRUE names the axes, and axes are drawn unless axes = FALSE; boxplot-option-defaults)
_BOX_DEFAULTS = {"varwidth": False, "ann": True, "axes": True}
# (the entries of pars that are drawn; R ignores others there that work as arguments: with pars = list(horizontal =
# TRUE), at = 4 or outline = FALSE the window is the usual one, so they are refused by name, never drawn)
_BOX_PARS = ("main", "xlab", "ylab", "xlim", "ylim")


def _box_drawable(args):
    """The arguments a drawn boxplot() has, then the entries of pars; NotSupported, by name, for one that Rill doesn't
    draw. The first of two with one name is the one read (_arg), so an argument given goes before its entry in pars
    (?boxplot: the arguments given "override those in pars", boxplot-pars-both; also ylim = NULL, boxplot-pars-null-given;
    and a formula's axis names, which are arguments by now, boxplot-pars-label)."""
    out, pars = [], NULL
    for n, v in args:
        if v is MISSING:
            continue
        if n == "pars":
            pars = v
        elif n in _BOX_DEFAULTS:
            if _yes(args, n, "boxplot", None) is not _BOX_DEFAULTS[n]:
                raise NotSupported("boxplot(%s = %s)" % (n, "FALSE" if _BOX_DEFAULTS[n] else "TRUE"))
        elif n == "width" and v is NULL:
            pass  # (the default, ?boxplot)
        elif n in _BOX_DRAWN:
            out.append((n, v))
        else:
            raise NotSupported("boxplot(%s =)" % n if n else "boxplot() with more unnamed arguments")
    if pars is NULL:
        return out  # (pars = NULL draws as without pars, boxplot-pars-null)
    if not isinstance(pars, RList) or pars.attrs and set(pars.attrs) - {"names"}:
        raise NotSupported("boxplot(pars =) other than a list")
    names = list(pars.attrs["names"].data) if pars.attrs and "names" in pars.attrs else [None] * len(pars.data)
    for i, (n, v) in enumerate(zip(names, pars.data)):
        if n not in _BOX_PARS:
            raise NotSupported("boxplot(pars =) with %s" % (n or "an unnamed entry"))
        if n in names[:i]:
            raise NotSupported("boxplot(pars =) with %s twice" % n)
        out.append((n, v))
    return out


def _is_flat(args):
    """Whether horizontal = says TRUE, for the axes' names; _draw_boxes checks the argument."""
    v = _arg(args, "horizontal")
    return isinstance(v, RVector) and len(v.data) == 1 and v.data[0] in (True, 1)


def _own_formula(call, x):
    """Whether the formula x is written in the call itself, boxplot(y ~ g), so that its environment is the one the call
    runs in. (Evaluating `~` keeps the list of its operands, formula.tilde, which no other formula has, such as one in
    main = beside a formula passed in: boxplot-formula-beside-another.)"""
    return any(isinstance(e, Lang) and e.attrs is None and isinstance(e.fn, Sym) and e.fn.name == "~"
               and e.args is x.args for _, e in call.args)


def _data_scope(data, fn):
    """The variables of data = as a dict by name (the first of a repeated name), None without data."""
    from .withdata import _scope
    if data is MISSING or data is NULL:
        return None
    if isinstance(data, RVector) and "dim" not in (data.attrs or ()):
        # (boxplot-formula-data-vector, for 1:3 and other plain values)
        raise _error("'data' must be a data.frame, environment, or list")
    from .frames import is_df
    if not isinstance(data, RList) or data.attrs and set(data.attrs) - {"names"} and not is_df(data):
        raise NotSupported("%s() of a formula with data = of this kind" % fn)
    if not is_df(data) and (any(not isinstance(v, RVector) or "dim" in (v.attrs or ()) for v in data.data)
                            or len({len(v.data) for v in data.data}) > 1):
        # (R checks the lengths too, with one of several errors: "variable lengths differ (found for 'g')" for y = 1:3 with
        # g = 1, and other words for y = 1:3 with two groups. None of them is written here)
        raise NotSupported("%s() of a formula with data = a list of other than vectors of one length" % fn)
    return _scope(data)


def _only_data(sess, expr, scope):
    """Whether expr can be evaluated without its environment: every variable is in scope, and it calls Rill's own
    functions only, none of them redefined where Rill can see it."""
    todo = [expr]
    while todo:
        e = todo.pop()
        if isinstance(e, Sym):
            if scope is None or e.name not in scope:
                return False
        elif isinstance(e, Lang):
            name = e.fn.name if isinstance(e.fn, Sym) else None
            if name is None or name in ("function", "~", "<-", "=", "<<-", "quote", "{") or name not in sess.builtins \
                    and name not in ("(", "&&", "||", "if") or sess._binding(name, sess.frame)[0] is not None:
                return False
            todo.extend(a for _, a in e.args)
        elif not isinstance(e, RVector) and e is not NULL:
            return False
    return True


def _in_formula(sess, call, x, expr, fn, scope=None, here=False):
    """The value of expr, an expression in fn's call with the formula x: among the data's variables first (scope, from
    _data_scope), then in the formula's own environment; here: in the calling function's instead, where plot() looks
    (?plot.formula: "evaluated in data enclosed in parent.frame()"): k in subset = y > k is the formula's for boxplot(),
    boxplot-formula-passed-subset, and the calling function's for plot(), plot-formula-caller-subset."""
    from .eval import _LoopJump, _Promise, LazyArg
    from .formula import GLOBAL_ENV
    if isinstance(expr, LazyArg):
        expr = expr.expr
    own = here or _own_formula(call, x)
    held = sess.frame, sess.scopes, sess.data_columns, sess.visible
    if isinstance(expr, _Promise):
        # (an argument the calling function was given in its `...`: a constant, or else evaluated where it was written,
        # without the data: boxplot-forwarded-subset, plot-forwarded-ylim, plot-callback-subset-in-with. A formula from
        # elsewhere can't see that `...`, and R stops there: refused)
        if not own and not isinstance(expr.expr, RVector):
            raise NotSupported("%s() of a formula from outside the function with subset = passed through ..." % fn)
        scope = None
    elif not own:
        if x.attrs.get(".Environment") is GLOBAL_ENV:
            sess.frame, sess.scopes, sess.data_columns = None, [], None
        elif not _only_data(sess, expr, scope):
            # (boxplot-formula-environment-values: Rill's formulas don't keep a function's environment)
            raise NotSupported("%s() of a formula made in another function, with variables that aren't in data =" % fn)
    frame, written = held[0], getattr(held[0], "call", None)
    if written is not None:
        # (a copy of its own, to tell an error of expr itself from one of the same call further in: the function
        # calling itself in expr: rill-graphics.test.ts, "an error in an argument")
        frame.call = copy.copy(written)
    try:
        if scope is not None:
            # (a copy: an assignment in one argument isn't seen in the next, plot-formula-assign-in-argument)
            scope = dict(scope)
            sess.note_bindings(scope)
            sess.scopes = sess.scopes + [(scope, len(sess.stacks))]
        value = sess.evaluate(expr)
    except _LoopJump:
        raise NotSupported("break or next in an argument of %s()" % fn)
    except RError as err:
        if written is not None and err.call is frame.call:
            # (R's header names a call of its own code there, not the function that calls fn: none is shown,
            # boxplot-formula-error-header, plot-formula-error-header. A call in expr
            # with an error of its own, or the function where a forwarded argument was written, is shown:
            # rill-graphics.test.ts, "an error in an argument")
            err.call = PLAIN
        raise
    finally:
        sess.frame, sess.scopes, sess.data_columns, sess.visible = held
        if written is not None:
            frame.call = written
    return value


def _formula_var(sess, call, x, data, name, fn):
    """The variable name of the formula x in fn's call: a column of data, else one of the formula's environment."""
    from .values import RBuiltin, RClosure
    from .withdata import PRIMITIVES
    scope = _data_scope(data, fn)

    def read(name):
        v = _in_formula(sess, call, x, sym(name), fn, scope=scope)
        kind = "NULL" if v is NULL else "list" if isinstance(v, RList) else "closure" if isinstance(v, RClosure) \
            else ("builtin" if v.name in PRIMITIVES else "closure") if isinstance(v, RBuiltin) else None
        if kind:
            raise _error("invalid type (%s) for variable '%s'" % (kind, name))  # (boxplot-formula-variable-kind)
        if not isinstance(v, RVector):
            raise NotSupported("%s() of a formula with this kind of variable" % fn)
        return v
    v = read(name)
    first, last = x.args[0][1], x.args[-1][1]
    if isinstance(first, Sym) and first.name != name and isinstance(last, Sym) and last.name == name \
            and len(read(first.name).data) != len(v.data):
        raise _error("variable lengths differ (found for '%s')" % name)  # (formula-lengths-differ)
    return v


def _formula_rows(n, args):
    """The rows, of n, that subset = keeps, in its order: their indices from 0, None for a row of missing values (an
    NA, or a row there isn't: plot(y ~ y) counts both in its index, plot-subset-missing-rows). The rules are those of
    indexing a vector: a short logical is recycled, 0 takes nothing, a negative number leaves its row out, 1.9 is 1, a
    factor its codes (boxplot-subset-rows, boxplot-subset-mixed-signs)."""
    from .access import _positions
    v = _arg(args, "subset")
    if v is MISSING or v is NULL:
        return list(range(n))  # (NULL: every row, boxplot-subset-null; plot() of numbers doesn't ask then)
    if isinstance(v, RList) or isinstance(v, RVector) and v.type == "complex":
        raise _error("invalid subscript type '%s'" % v.type)  # (boxplot-subset-list, boxplot-subset-complex)
    if not isinstance(v, RVector) or v.type not in ("logical", "integer", "double"):
        raise NotSupported("subset = of this kind of value")  # (a string is a row's name in R)
    with mem.reserve(max(n, len(v.data)), "integer", (len(v.data), "integer")):
        try:
            rows = _positions(v, RVector("logical", range(n)), PLAIN)
        except RError as err:
            raise _error(err.message)
        return [i if i is not None and i < n else None for i in rows]


def _grouped_boxes(y, g, args):
    """The boxes of y ~ g: (level, values, their names or None) for each level of g, in the levels' order (?boxplot).
    The rows of subset = come first, then those with y or g missing are left out ("ignore missing values in either the
    response or the group"), and only then is a g that isn't a factor made one: a group without values is no box, where
    a factor's level without values keeps its place (boxplot-formula-missing-groups, formula-factor-empty-level). Values
    keep their names, for the outliers (boxplot-formula-outlier-names). y and g have one length: the callers check it."""
    from .factors import is_factor, levels_of
    from .mkfactor import factor
    values, names = _numbers_named(y, "boxplot()")
    if not isinstance(g, RVector) or not is_factor(g) and g.attrs and set(g.attrs) - {"names"}:
        raise NotSupported("boxplot() of groups of this kind")
    n, subset = len(values), _arg(args, "subset")
    size = max(n, len(subset.data) if isinstance(subset, RVector) else 0)
    # (the rows kept and the groups' codes; the groups' values and names, and a list for each: at most one a row and a level)
    levels = levels_of(g) if is_factor(g) else ()
    with mem.reserve(size, "double", (4 * size, "integer"), (3 * size + 16 * len(levels), "list")):
        # (NA and NaN are missing in either: boxplot-formula-group-nan)
        there = [v is not None and v == v and e is not None and e == e for v, e in zip(values, g.data)]
        rows = [i for i in _formula_rows(n, args) if i is not None and there[i]]
        if is_factor(g):
            codes = g.data
        else:
            # (made from each row kept once, however often subset = repeats it: the levels are the same)
            once = sorted(set(rows))
            f = factor(None, None, [("x", RVector(g.type, [g.data[i] for i in once]))])
            levels, codes = levels_of(f), dict(zip(once, f.data))
        groups = [(level, [], None if names is None else []) for level in levels]
        for i in rows:
            _, kept, labels = groups[codes[i] - 1]
            kept.append(values[i])
            if labels is not None:
                labels.append(names[i])
        return groups


def _subset_too(sess, call, x, data, names, values):
    """plot(y ~ x)'s evaluated arguments (names and values), with the rows of subset = taken from each value that has one
    element for each row (?plot.formula: "those arguments in ... that are of the same length as data are subjected to the
    subsetting"; the rows count, not the columns: ylim = c(0, 10) isn't subsetted with 3 rows of 2 columns, and without
    data the variables' length counts: plot-subset-other-arguments). Lists and ylab are left as they are."""
    from .frames import is_df, nrow_of
    subset = values[names.index("subset")]
    plain = [i for i, (n, v) in enumerate(zip(names, values))
             if n not in ("x", "data", "subset", "ylab") and isinstance(v, RVector)]
    if is_df(data):
        n = nrow_of(data)
    elif isinstance(data, RList) and data.data:
        n = len(data.data[0].data)
    else:
        v = _in_formula(sess, call, x, x.args[0][1], "plot")
        n = len(v.data) if isinstance(v, RVector) else 0
    plain = [i for i in plain if len(values[i].data) == n]
    if not plain or subset is MISSING:
        return values
    rows = [] if subset is NULL else _formula_rows(n, [("subset", subset)])
    if rows == list(range(n)):
        return values
    if n == 1:
        # (each argument of one element would be repeated or lost, main and type too: an error in some)
        raise NotSupported("plot() of one row with subset = that doesn't keep it once")
    values = list(values)
    with mem.reserve(len(plain) * len(rows), "character"):
        for i in plain:
            v = values[i]
            if v.attrs and set(v.attrs) - {"names", "levels", "class"}:
                raise NotSupported("plot(%s =) of this kind of value with subset =" % names[i])
            attrs = {a: w for a, w in v.attrs.items() if a != "names"} if v.attrs else None
            values[i] = RVector(v.type, [None if k is None else v.data[k] for k in rows], attrs)
    return values


def _left_out(sess, v):
    """Whether subset = v is the bare name of an argument that the calling function's own call left out, perhaps through
    several functions or a default that names another such argument: plot(y ~ x) draws every row then
    (plot-subset-not-given, plot-subset-default-not-given). (keep) or keep > 1 is an error (plot-subset-not-given-stops)."""
    from .eval import LazyArg, _dot_index, _Promise, _RELEASED
    if not isinstance(v, LazyArg):
        return False
    e, frame, seen = v.expr, sess.frame, set()
    while True:
        while isinstance(e, _Promise):
            if e.env is _RELEASED:
                # (used before, and its answer kept)
                return isinstance(e.expr, Sym) and e.absent
            e, frame = e.expr, e.env
        if e is MISSING:
            return True
        if not isinstance(e, Sym) or not hasattr(frame, "missing"):
            return False
        if (frame, e.name) in seen:
            # (defaults that name themselves or each other, k = k or k = j, j = k: plot-subset-default-names-itself)
            return True
        seen.add((frame, e.name))
        # (what the argument was given or has as its default, which may be the name of another one:
        # plot-subset-default-passed-on)
        index = _dot_index(e.name)
        if index is None:
            e = frame.bindings.get(e.name)
        elif frame.dots is None:
            # (the ... of a function around this one: plot-subset-outer-dots)
            return False
        elif index > len(frame.dots):
            return True
        else:
            e = frame.dots[index - 1][1]


def _box_dots(sess, call, args, scoped=("subset",), fn="boxplot"):
    """args, (name or None, value) pairs, each LazyArg evaluated once. Without a formula: in the call's order. With one
    (as x), the arguments in scoped are evaluated with the data's variables in front, the others where the call is. The
    order: boxplot() has data, subset, xlab, ylab, then the others in the call's order (boxplot-argument-order); plot()
    has data, the others as they come here (ylab last), then subset (plot-argument-order)."""
    from .eval import LazyArg, force_arg
    from .formula import is_formula
    x = _arg(args, "x")
    if not is_formula(x):
        return [(n, force_arg(sess, v)) for n, v in args]
    plotting = fn == "plot"
    if plotting:
        args = [(n, v) for n, v in args if n != "subset" or not _left_out(sess, v)]
    names, values = [n for n, _ in args], [v for _, v in args]
    # (data is named here also when it was given by position: _formula_method_args, _plot_args)
    data = MISSING
    if "data" in names:
        at = names.index("data")
        data = values[at] = force_arg(sess, values[at])
    first = () if plotting else ("subset", "na.action", "drop", "sep", "lex.order", "xlab", "ylab")
    order = sorted(range(len(args)), key=lambda i: first.index(names[i]) if names[i] in first
                   else len(first) + (plotting and names[i] == "subset"))
    scope, wide = None, len(data.data) if isinstance(data, RList) else 0
    # (a name and a binding for each of data's variables, and the copy an evaluation has)
    with mem.reserve(2 * wide, "character"):
        if any(n in scoped and isinstance(v, LazyArg) for n, v in args):
            scope = _data_scope(data, fn)
        for i in order:
            n, v = names[i], values[i]
            if isinstance(v, LazyArg):
                values[i] = _in_formula(sess, call, x, v.expr, fn, scope=scope, here=plotting) if n in scoped \
                    else force_arg(sess, v)
        if plotting and "subset" in names:
            values = _subset_too(sess, call, x, data, names, values)
    return list(zip(names, values))


def _formula_method_args(sess, call, args, fn="boxplot"):
    """The arguments of boxplot(...), or of plot(...) without x, with a formula call's under the formula method's names:
    the formula "x", then "data" and the others (?boxplot, ?plot.formula). Any other call's are returned as they are.
    The method is chosen by x, or without one by the call's first argument, evaluated (boxplot-formula-by-name-second,
    -not-one; boxplot(formula = y ~ g, 4:6) has x = 4:6, boxplot-formula-by-name-beside-x)."""
    from .args import Closure, DOTS, match
    from .eval import force_arg
    from .formula import is_formula
    at = next((i for i, (n, _) in enumerate(args) if n == "x"), None)
    named = at is None
    if named:
        if args:
            at = 0
            args = [(args[0][0], force_arg(sess, args[0][1]))] + list(args[1:])
        if not args or not is_formula(args[0][1]):
            # (boxplot-formula-by-name-second, -not-one; plot-no-arguments, plot-only-named, plot-y-only, whose "Calls:"
            # line has one more name in R, left out here: design/rill.md §14)
            err = RError('argument "x" is missing, with no default', _method_call(fn + ".default", call))
            err.frames = [fn, fn + ".default"]
            raise err
    elif not is_formula(args[at][1]):
        return args
    if fn == "plot":
        # (plot() matches the method's other arguments itself, _plot_args)
        if not "formula".startswith(args[0][0] or "?"):
            raise NotSupported("plot() of a formula given as %s =" % args[0][0])
        return [("x", args[0][1])] + list(args[1:])
    # (x, matched by the generic, is unnamed for the method unless the call has x = itself)
    by_name = named or any(n == "x" for n, _ in call.args)
    probe = Lang(sym("boxplot.formula"), [(None if i == at and not by_name else n, v) for i, (n, v) in enumerate(args)])
    # (?boxplot's usage: subset and the rest stand after ..., so only formula and data can be shortened)
    sig = Closure("formula", "data", DOTS, "subset", "na.action", "xlab", "ylab", "add", "ann", "horizontal", "drop",
                  "sep", "lex.order")
    try:
        plan = match(probe, sig, "boxplot.formula")
    except RError as err:
        if err.call is probe:
            err.call, err.frames = _method_call("boxplot.formula", call), ["boxplot"]
        raise
    if plan[at] != "formula":
        # (boxplot-formula-given-as-x, and two other ways: boxplot-formula-incorrect)
        raise _error("'formula' missing or incorrect")
    return [("x" if formal == "formula" else formal or n, v) for (n, v), formal in zip(args, plan)]


def _numbers_named(v, what):
    """(values as floats, None for NA; their names or None) of a plain numeric vector; other kinds are refused, each
    refusal naming `what`."""
    from .factors import is_factor
    if not isinstance(v, RVector) or v.type not in ("logical", "integer", "double") or is_factor(v) \
            or v.attrs and set(v.attrs) - {"names"}:
        raise NotSupported("%s of this kind of value" % what)
    # (half the sum of two values is taken, a lone one's with itself: R 4.5.3 has statistics for 1073741823L and NA,
    # with a warning, for 1073741824L (2^30); it has them for the double below 2^1023 and Inf for 2^1023; the same
    # below 0. Rill's own limit: from there on the values are refused, box-largest-integer, box-largest-double)
    top = 2.0 ** 1023 if v.type == "double" else 2.0 ** 30
    values = [None if e is None else float(e) for e in v.data]
    if any(e is not None and top <= abs(e) < math.inf for e in values):
        raise NotSupported("%s of values this large" % what)
    names = v.attrs.get("names") if v.attrs else None
    return values, None if names is None else list(names.data)


def _five_numbers(xs):
    """Tukey's five numbers of the sorted values xs, at least one: minimum, lower hinge, median, upper hinge, maximum.
    A hinge is the median of a half of the values, the middle one counted in both halves when their number n is odd.
    That fits ?boxplot.stats ("The hinges equal the quartiles for odd n", "differ for even n", and are observations
    when n leaves 1 or 2 divided by 4), and R 4.5.3's statistics for the squares of 1:n, n = 1 to 9."""
    def median(part):
        k = len(part)
        return 0.5 * (part[(k - 1) // 2] + part[k // 2])
    half = (len(xs) + 1) // 2
    return [xs[0], median(xs[:half]), median(xs), median(xs[-half:]), xs[-1]]


def _box_coef(args):
    """range, how many box lengths the whiskers reach at most: 1.5 by default (?boxplot's usage; box-default-range: with
    hinges 2 and 4, 7 is inside and 7.0000001 an outlier)."""
    v = _arg(args, "range")
    if v is MISSING:
        return 1.5
    if v is not NULL and not (isinstance(v, RVector) and v.type in ("logical", "integer", "double")):
        raise NotSupported("boxplot(range =) of this kind of value")
    # (R 4.5.3's errors: boxplot-range-na, boxplot-range-negative; range = NULL and c(1, 2) measured)
    if v is NULL or len(v.data) != 1:
        _flag(v)  # (raises)
    if v.data[0] is None or v.data[0] != v.data[0]:
        raise _error("missing value where TRUE/FALSE needed")
    coef = float(v.data[0])
    if coef < 0:
        raise _error("'coef' must not be negative")
    return coef


def _box_stats(sess, values, coef):
    """One box's (five statistics, number of values, notch ends, indices of the outliers), as ?boxplot.stats says."""
    kept = [i for i, v in enumerate(values) if v is not None and v == v]  # ("NAs and NaNs are allowed and omitted")
    if not kept:
        # (no value: every statistic is NA, boxplot-empty-group)
        return [None] * 5, 0, [None] * 2, []
    stats = _five_numbers(sorted(values[i] for i in kept))
    low, mid, high = stats[1:4]
    length = high - low
    out = []
    if coef > 0:  # ("A value of zero causes the whiskers to extend to the data extremes (and no outliers be returned)")
        if length != length:
            # (both hinges the same infinity: the infinite values are the outliers, boxplot-infinite-outliers)
            out = [i for i in kept if math.isinf(values[i])]
        else:
            reach = coef * length
            if reach != reach:
                raise NotSupported("boxplot(range = Inf) of a box without length")
            # ("the most extreme data point which is no more than coef times the length of the box away from the box":
            # at hinges 2 and 4, R 4.5.3 keeps 7 and has 7.0000001 as an outlier, keeps -1 and not -1.0000001)
            out = [i for i in kept if values[i] < low - reach or values[i] > high + reach]
        if out:
            outside = set(out)
            inside = [values[i] for i in kept if i not in outside]
            if not inside:
                # (c(Inf, Inf): R 4.5.3 has whiskers Inf and -Inf, the range of no values, with its warnings)
                _warn_empty(sess)
            stats[0], stats[4] = min(inside, default=math.inf), max(inside, default=-math.inf)
    # ("The notches (if requested) extend to +/-1.58 IQR/sqrt(n)", about the median)
    notch = 1.58 * length / math.sqrt(len(kept))
    return stats, len(kept), [mid - notch, mid + notch], out


def _box_groups(x, args):
    """boxplot(x, ...)'s groups without a formula: x's elements for a list, else x and the unnamed arguments ("Either a
    numeric vector, or a single list containing such vectors. Additional unnamed arguments specify further data as
    separate vectors", ignored after a list: ?boxplot)."""
    from .frames import is_df
    if isinstance(x, RList):
        if x.attrs and set(x.attrs) - {"names"} and not is_df(x):
            raise NotSupported("boxplot() of this kind of list")
        parts = x.data
        names = x.attrs.get("names") if x.attrs else None
        names = None if names is None else list(names.data)
    else:
        parts = [x] + [v for n, v in args if not n and v is not MISSING]
        # (any named argument that isn't one of boxplot.default's own leaves the groups without names: "" for each,
        # boxplot-names-implicit, boxplot-options-not-groups)
        own = set(_BOX_FORMALS) - set(_BOX_FORMULA_ONLY)
        names = [""] * len(parts) if any(n and n not in own and v is not MISSING for n, v in args) else None
    if names is None:
        names = [str(i + 1) for i in range(len(parts))]  # (boxplot-several-vectors)
    # (NULL is a group without values: list(a = 1:3, b = NULL) has n = 3 0 in R 4.5.3)
    return [(name,) + (([], None) if v is NULL else _numbers_named(v, "boxplot()")) for name, v in zip(names, parts)]


# (the formula method's arguments, which boxplot.default doesn't have, ?boxplot)
_BOX_FORMULA_ONLY = ("data", "subset", "na.action", "drop", "sep", "lex.order")


def _box_formula(sess, call, f, args):
    """boxplot(y ~ g, data) as (groups, the other arguments, with the axes' names)."""
    sides = [e for _, e in f.args]
    if len(sides) != 2 or not all(isinstance(e, Sym) and e.name != "." for e in sides) \
            or sides[0].name == sides[1].name:
        raise NotSupported("boxplot() of a formula other than y ~ g, two variables' names")
    for n, v in args:
        if n in ("na.action", "drop", "sep", "lex.order") and v is not MISSING and not (n == "na.action" and v is NULL):
            raise NotSupported("boxplot(%s =)" % n)
    data = _arg(args, "data")  # (named also when it was given by position, _formula_method_args)
    if any(not n and v is not MISSING for n, v in args):
        raise NotSupported("boxplot() of a formula with more unnamed arguments")
    y, g = (_formula_var(sess, call, f, data, e.name, "boxplot") for e in sides)
    groups = _grouped_boxes(y, g, args)
    rest = [(n, v) for n, v in args if n and n not in _BOX_FORMULA_ONLY]
    # (the group's name labels the groups' axis and the response's the other, so horizontal = TRUE swaps them; an xlab
    # or ylab given stays with its axis. Read from the text in R 4.5.3's pdf())
    for name, e in zip(("xlab", "ylab") if _is_flat(args) else ("ylab", "xlab"), sides):
        if _arg(rest, name) is MISSING:
            rest = [(n, v) for n, v in rest if n != name] + [(name, _cv(e.name))]
    return groups, rest


def _box_colours(args, name, default, n):
    """col or border for n boxes, recycled (?boxplot): CSS colours, "none" for one that draws nothing (NA, and 0, the
    transparent background; R 4.5.3's pdf() has no box, line or outlier in them), None for the page's ink."""
    v = _arg(args, name)
    if v is MISSING:
        return [default] * n
    if v is NULL or isinstance(v, RVector) and not v.data:
        return [None if name == "border" else "none"] * n  # (NULL: the border is drawn as by default, no fill)
    if not isinstance(v, RVector) or v.type == "logical" and any(e is not None for e in v.data):
        raise NotSupported("boxplot(%s =) of this kind of value" % name)
    cols = ["none" if e is None else _colour(RVector(v.type, [e]), "boxplot", None, None) for e in v.data]
    return ["none" if cols[i % len(cols)] == _BACKGROUND else cols[i % len(cols)] for i in range(n)]


def _box_names(names, at):
    """The names under the boxes at the positions at, as (positions, words); None for a name that is NA."""
    if isinstance(names, RVector) and names.type == "logical" and names.data:
        words = _shown_names(names, at, "boxplot(names =)")
        words = words if any(words) else [""] * len(at)  # (names = NA: none, whatever the number of boxes)
    elif names is NULL or not names.data:
        words = _tick_labels(at)  # (names = NULL at 1 and 4: "1" and "4" in R 4.5.3, though "1" and "2" by default)
    else:
        # (as.character()'s text, 15 digits of a number: names = c(1/3, 2) shows 0.333333333333333 and 2, 1e5 is 1e+05
        # and 100000L 100000 in R 4.5.3's pdf(); nothing for NA)
        from .base import coerce_elt
        words = [None if e is None else coerce_elt(e, names.type, "character") for e in names.data]
    if len(words) != len(at):
        raise NotSupported("boxplot(names =) of another length than the boxes")
    return at, words


def _box_names_drawn(sess, usr, names, flat):
    """Those of _box_names() that R draws along the axis, a window usr: the places inside it, as axis()'s ticks are,
    less the names that would run into the one before, by the rule measured for bars (_names_in_figure): the same in
    R 4.5.3's pdf() for 476 calls, upright and horizontal, with add = TRUE, xlim and par(mfrow =)."""
    lo, hi = sorted(usr[2:] if flat else usr[:2])
    # (at = 1 to 4 and xlim = c(1.5, 3): "a" at 1 is outside the window and isn't drawn, though its place is on the
    # page; nor does it keep the next one away. The tolerance is axis()'s: drawn 1.192e-7 of the window's width outside,
    # not at 1.193e-7, at both ends of both axes)
    fuzz = (hi - lo) * 2.0 ** -23
    inside = [(a, w) for a, w in zip(*names) if lo - fuzz <= a <= hi + fuzz]
    return _names_in_figure(sess, usr, [a for a, _ in inside], [w for _, w in inside], flat)


def _box_width(at, pars):
    """The boxes' width at the positions at. ?boxplot's default pars has boxwex = 0.8: two or more boxes are 0.8 wide,
    however close or far apart. A pars given, even list() or NULL, takes that list's place, and ?bxp's own default
    "depends on at and typically is 0.8": it is 0.8 times the 10% quantile (quantile()'s default kind) of the gaps
    between neighbouring positions, in order. A lone box is 0.4 wide both ways. (Read from R 4.5.3's pdf() for calls
    with 1 to 14 boxes: at 1, 2, 4, 9 the gaps 1, 2, 5 give 0.96, at 1, 1, 5 0.32, at 1, 1 0; gaps of 1 to 11 give 1.6
    and 1 to 12 1.68; limits, add, horizontal, notch and boxes without values change nothing.)"""
    if len(at) == 1:
        return 0.4
    if not pars:
        return 0.8
    places = sorted(at)
    gaps = sorted(b - a for a, b in zip(places, places[1:]))
    h = 0.1 * (len(gaps) - 1)
    k = int(h)
    above = gaps[min(k + 1, len(gaps) - 1)]
    return 0.8 * (gaps[k] + (h - k) * (above - gaps[k]))


def _box_items(centre, wide, stats, conf, outliers, notch, flat, fill, ink):
    """One box's drawing: ?bxp's box, median line, whiskers, their ends ("staples") and outliers. wide is the box's
    width. All positions and line kinds were read from the page R 4.5.3's pdf() writes (rill-graphics.test.ts has
    several). What isn't finite isn't drawn, a line with such an end not at all, as there."""
    points = lambda pairs: [(y, x) if flat else (x, y) for x, y in pairs]
    finite = lambda *ys: all(y is not None and math.isfinite(y) for y in ys)
    items = []
    paint = None if fill == "none" else fill

    def line(pairs, lwd=1.0, lty=1):
        if ink != "none" and finite(*(y for _, y in pairs)):
            items.append(("xy", points(pairs), "l", {"col": ink, "lwd": lwd, "lty": lty, "pch": 1, "cex": 1.0}))
    low, q1, mid, q3, high = stats
    left, right = centre - wide / 2, centre + wide / 2
    # (?bxp: a notch uses notch.frac = 0.5 of the width, a staple staplewex = 0.5 of it: a quarter to each side)
    inner = centre - wide / 4, centre + wide / 4
    if finite(q1, q3) and wide == 0 and not notch:
        # (boxes at one place with pars given: R's page has the box as an upright line)
        line([(centre, q1), (centre, q3)])
    elif finite(q1, q3) and not notch:
        (a, b), (c, d) = points([(left, q1), (right, q3)])
        items.append(("rect", [(a, b, c, d)], paint, ink))
    elif finite(q1, q3):
        corners = points([(left, q1), (right, q1), (right, conf[0]), (inner[1], mid), (right, conf[1]), (right, q3),
                          (left, q3), (left, conf[1]), (inner[0], mid), (left, conf[0])])
        items.append(("polygon", [x for x, _ in corners], [y for _, y in corners], paint, ink))
    else:
        # (one hinge infinite: the other's side of the box alone)
        for q in (q1, q3):
            line([(left, q), (right, q)])
    # (?bxp: "medlwd defaults to 3 x the default lwd"; as wide as the notch leaves the box; whiskers are "dashed")
    line([(x, mid) for x in (inner if notch else (left, right))], lwd=3.0)
    for end, hinge in ((low, q1), (high, q3)):
        # (a whisker of no length, a dot on the box's edge in R's page, isn't an item: the edge covers it)
        if end != hinge:
            line([(centre, end), (centre, hinge)], lty=2)
        line([(x, end) for x in inner])
    seen = [(centre, y) for y in outliers if math.isfinite(y)]
    if seen and ink != "none":
        items.append(("xy", points(seen), "p", {"col": ink, "lwd": 1.0, "lty": 1, "pch": 1, "cex": 1.0}))
    return items


def boxplot(sess, call, args):
    """boxplot(x, ...) and boxplot(y ~ g, data): a box for each group, from its five numbers; the statistics
    themselves, invisibly, or visibly without drawing (plot = FALSE)."""
    from .formula import is_formula
    args = _box_dots(sess, call, _formula_method_args(sess, call, args))
    _refuse(args, "boxplot")
    x = _arg(args, "x")
    rest = [(n, v) for n, v in args if n != "x"]
    if is_formula(x):
        groups, rest = _box_formula(sess, call, x, rest)
        return _boxplot(sess, call, rest, groups)
    for n in _BOX_FORMULA_ONLY:
        if _arg(rest, n) is not MISSING:
            raise NotSupported("boxplot(%s =) without a formula" % n)
    parts = x.data if isinstance(x, RList) else [x] + [v for n, v in rest if not n]
    size = sum(len(v.data) for v in parts if isinstance(v, RVector))
    # (the values as floats, and their names when they have any)
    with mem.reserve(size, "double", (size, "list")):
        groups = _box_groups(x, rest)
        return _boxplot(sess, call, [(n, v) for n, v in rest if n], groups, False)


def _boxplot(sess, call, args, groups=None, formula=True):
    """The boxes of groups, a list of (name, values, the values' names or None): computed, drawn on a new page or, with
    add = TRUE, on the current one, and returned as ?boxplot's list. formula: the groups are a formula's (or a
    factor's), whose axes are named already."""
    if groups is None:
        groups, formula = _box_groups(_arg(args, "x"), [(n, v) for n, v in args if n != "x"]), False
    m = len(groups)
    if not m:
        # (boxplot-empty-list, boxplot-formula-nothing. The user's own call is the method's when it has no formula; a
        # formula's or factor's boxes come from another call, so none is shown)
        err = _error("invalid first argument")
        if not formula:
            err.call, err.frames = _method_call("boxplot.default", call), ["boxplot", "boxplot.default"]
        raise err
    names = _arg(args, "names")
    if names is MISSING:
        names = RVector("character", [name for name, _, _ in groups])
    elif names is not NULL:
        if not isinstance(names, RVector) or names.attrs and set(names.attrs) - {"names"}:
            raise NotSupported("boxplot(names =) of this kind of value")
        if len(names.data) > m:  # (boxplot-names-too-many; fewer are allowed, boxplot-names-given)
            raise _error("'names' attribute [%d] must be the same length as the vector [%d]" % (len(names.data), m))
    coef = _box_coef(args)
    size = max(len(values) for _, values, _ in groups)
    total = sum(len(values) for _, values, _ in groups)
    # (each group's values sorted, the outliers and their names; and a box's statistics, 900 bytes with their copy
    # in the value, measured for 3000 boxes)
    with mem.reserve(total, "double", (total, "double"), (3 * size, "list"), extra_bytes=900 * m):
        boxes = [_box_stats(sess, values, coef) for _, values, _ in groups]
        outliers = [[values[i] for i in box[3]] for box, (_, values, _) in zip(boxes, groups)]
        out = _dbl([v for one in outliers for v in one])
        if any(box[3] and labels is not None for box, (_, _, labels) in zip(boxes, groups)):
            # (boxplot-outlier-names; "" for a group whose values have no names, when another's outliers have)
            words = ["" if labels is None else labels[i]
                     for box, (_, _, labels) in zip(boxes, groups) for i in box[3]]
            out.attrs = {"names": RVector("character", words)}
        value = _named_list([
            ("stats", _dbl([v for box in boxes for v in box[0]], {"dim": _iv(5, m)})),
            ("n", _dv(*(box[1] for box in boxes))),
            ("conf", _dbl([v for box in boxes for v in box[2]], {"dim": _iv(2, m)})),
            ("out", out),
            ("group", _dv(*(k + 1 for k, one in enumerate(outliers) for _ in one))),
            ("names", names)])
        plot_it = _arg(args, "plot")
        if plot_it is not MISSING and not _flag(plot_it):
            sess.visible = True
            return value
        # (what drawing takes: 3070 bytes for a box, notched and with an outlier, measured for 3000 boxes, and 152
        # for each outlier more, measured for 200000)
        with mem.reserve(m, "double", extra_bytes=3200 * m + 160 * len(out.data)):
            _draw_boxes(sess, _box_drawable(args), boxes, outliers, names, _arg(args, "pars") is not MISSING)
    sess.visible = False
    return value


def _draw_boxes(sess, args, boxes, outliers, names, pars):
    """The boxes drawn, on a new page or the current one. pars: the call gave pars =, even an empty one."""
    fn, m = "boxplot", len(boxes)
    if _log_axes(args, fn):
        raise NotSupported("boxplot(log =)")
    flat = _yes(args, "horizontal", fn, False)
    outline = _yes(args, "outline", fn, True)
    # ("defaults to 1:n where n is the number of boxes", ?boxplot)
    at = [float(k + 1) for k in range(m)]
    if _arg(args, "at") not in (MISSING, NULL):
        at = _numbers(_arg(args, "at"), "boxplot(at =)")
        if len(at) != m:  # (boxplot-at-len; before the page starts, failed-window)
            raise _error("'at' must have same length as 'z$n', i.e. %d" % m)
        if not all(a is not None and math.isfinite(a) for a in at):
            raise NotSupported("boxplot(at =) with missing or infinite positions")
    # (a lone box has no name, whatever names = is: names = "Q" isn't in R 4.5.3's page)
    named = _box_names(names, at) if m > 1 else ([], [])
    notch = _arg(args, "notch")
    notch = notch is not MISSING and _flag(notch)
    add = _arg(args, "add")
    if add is not MISSING and not (isinstance(add, RVector) and add.type in ("logical", "integer", "double")):
        raise NotSupported("boxplot(add =) of this kind of value")
    add = add is not MISSING and _flag(add)
    xlab, ylab, main = (_string1(_arg(args, n), "boxplot(%s =)" % n) for n in ("xlab", "ylab", "main"))

    # The window along the values: the statistics, the outliers drawn and the notches, those that are finite
    # (boxplot-windows, boxplot-infinite-outlier-warning, boxplot-notch, boxplot-outline-notch-out-hidden).
    shown = [v for box in boxes for v in box[0]]
    if outline:
        shown += [v for one in outliers for v in one]
    if notch:
        shown += [v for box in boxes for v in box[2]]
    empty = _arg(args, "ylim") in (MISSING, NULL) and not any(v is not None and math.isfinite(v) for v in shown)
    if empty:
        _warn_empty(sess)  # (with add = TRUE too, R 4.5.3)
    if add:
        # (the page keeps its window and titles, xlim, ylim and main aren't used: boxplot-add-lims)
        page = _started(sess)
        if page.log:
            raise NotSupported("boxplot(add = TRUE) on logarithmic axes")
    else:
        def window():
            # (horizontal = TRUE swaps the axes, "Graphical parameters xlim/ylim and xaxs/yaxs are reversed in
            # this case", ?bxp: an error names the axis drawn on, the horizontal one first: boxplot-nothing, and both
            # limits NA measured)
            values, places = "ylim", "xlim"
            order = [(values, "x"), (places, "y")] if flat else [(places, "x"), (values, "y")]
            limits = {}
            for pair in order:
                limits[pair[0]] = _limits(args, fn, [pair])[0]
                if empty and pair[0] == values:
                    raise _error("need finite '%slim' values" % pair[1])
            # ("xlim now defaults to xlim = range(at, *) + c(-0.5, 0.5)", ?bxp)
            across = _window(limits[places] or (min(at) - 0.5, max(at) + 0.5), [], "y" if flat else "x")
            along = _window(limits[values], shown, "x" if flat else "y")
            return along + across if flat else across + along
        page = _bars_page(sess, args, _windowed(sess, window), xlab or "", ylab or "", main, fn)
        page.bare = True  # (until the colours are read: an unknown one leaves the window without axes)
    fills = _box_colours(args, "col", "#d3d3d3", m)  # ("lightgray", ?boxplot, in col2rgb()'s numbers)
    inks = _box_colours(args, "border", None, m)
    if not add:
        page.bare = False
    wide = _box_width(at, pars)
    outside = unknown = False
    for k, (box, one) in enumerate(zip(boxes, outliers)):
        stats, n, conf, _ = box
        if not n:
            continue
        for item in _box_items(at[k], wide, stats, conf, one if outline else [], notch, flat, fills[k], inks[k]):
            _add(sess, page, item)
        # (each infinity named once, in the data's order; none with outline = FALSE)
        lost = list(dict.fromkeys(v for v in one if math.isinf(v))) if outline else []
        if lost:
            sess.warn("Outlier%s (%s) in boxplot %d %s not drawn" % (
                "s" if len(lost) > 1 else "", ", ".join("Inf" if v > 0 else "-Inf" for v in lost), k + 1,
                "are" if len(lost) > 1 else "is"), PLAIN)
        outside = outside or conf[0] < stats[1] or conf[1] > stats[3]
        unknown = unknown or conf[0] != conf[0] or conf[1] != conf[1]
    if notch and outside:
        # (once, after every box, by any amount: a notch 1.2e-16 past its hinge warns, one on it doesn't)
        sess.warn("some notches went outside hinges ('box'): maybe set notch=FALSE", PLAIN)
    elif notch and unknown:
        # (an infinite box's notch has no place, and no other box warned: R 4.5.3 stops here, the boxes drawn)
        raise _error("missing value where TRUE/FALSE needed")
    named = _box_names_drawn(sess, page.usr, named, flat)
    if add:
        if named[0]:
            _add(sess, page, ("axis", 2 if flat else 1, named[0], named[1], None))
    elif flat:
        page.yaxis = named
    else:
        page.xaxis = named


def points(sess, call, args):
    """points(x, y, ...): points on the current plot."""
    return _low_level(sess, call, args, "points", "p")


def title(sess, call, args):
    """title(main, sub, xlab, ylab): draw in the margins over the plot's own labels."""
    _only(args, ("main", "sub", "xlab", "ylab") + _TITLE_STYLE, "title")
    _refuse(args, "title")
    page = _current(sess, call)
    for name in ("main", "sub", "xlab", "ylab"):
        label = _string1(_arg(args, name), "title(%s =)" % name)
        if label is not None:
            _add(sess, page, _title_item(args, "title", name, label))
    sess.visible = False
    return NULL


def rect(sess, call, args):
    """rect(xleft, ybottom, xright, ytop): rectangles."""
    _only(args, ("xleft", "ybottom", "xright", "ytop", "col", "border"), "rect")
    page = _current(sess, call)
    l, b, r, t = _four(args, ("xleft", "ybottom", "xright", "ytop"), "rect")
    if None in (l, b, r, t):
        raise NotSupported("rect() without all four sides")
    lens = [len(l), len(b), len(r), len(t)]
    if 0 in lens:
        if any(lens):
            raise RError("cannot mix zero-length and non-zero-length coordinates", call)
        return _drawn(sess, page, ("nothing",))
    n = max(lens)
    boxes = [(l[i % len(l)], b[i % len(b)], r[i % len(r)], t[i % len(t)]) for i in range(n)]
    boxes = [q for q in boxes if all(e is not None and math.isfinite(e) for e in q)]
    fill = _plain_col(args, "rect", fmt.deparse(call), ["rect"]) if _arg(args, "col") not in (MISSING, NULL) else None
    return _drawn(sess, page, ("rect", boxes, fill, _border(args, "rect", call)))


ENTRIES = {"plot": plot, "points": points, "lines": lines, "abline": abline, "par": par, "dev.off": dev_off,
           "graphics.off": graphics_off, "text": text, "mtext": mtext, "title": title, "axis": axis, "box": box,
           "segments": segments, "arrows": arrows, "rect": rect, "polygon": polygon, "curve": curve,
           "layout": layout,
           "hist": hist, "barplot": barplot, "boxplot": boxplot}
ENTRIES.update((name, _marking(ENTRIES[name])) for name in (
    "plot", "points", "lines", "abline", "text", "mtext", "title", "axis", "box", "segments", "arrows", "rect", "polygon",
    "curve", "hist", "barplot", "boxplot"))
