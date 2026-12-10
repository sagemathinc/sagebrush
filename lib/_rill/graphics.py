"""Base graphics (design/rill.md A5): plot(), points(), lines() and abline(), drawn with lib/_graphics.py, Sagebrush's
own SVG renderer, as the other modes' figures are.

What R does, observed with the corpus oracle (R 4.5.3) as a black box and read in R's documentation (?plot.default,
?plot.xy, ?points, ?lines, ?abline, ?par):

- plot(x, y) starts a new page; points(), lines() and abline() draw on the current one, and with none R's error is
  "plot.new has not been called yet", from plot.xy (points, lines) or int_abline (abline).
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

import math

import _graphics

from . import fmt
from .args import match
from .eval import NotSupported, RError, MISSING
from .values import NULL, RList, RVector, Sym, has_class

# the page size, in pixels: R's default device is 7 inches square
_SIZE = 504
# (type "b": the gap left at each end of a segment, in inches, and R's default plot region, 7 inches less its
# default margins, in inches, par("pin"))
_GAP_IN = 0.1
_PLOT_IN = (5.76, 5.16)


def _call(text):
    """The call R names in an error raised inside one of its graphics functions, as R 4.5.3 writes it."""
    from .parse import parse
    return parse(text)[0]


def _error(message, call_text, frames):
    e = RError(message, _call(call_text))
    e.frames = frames
    return e


class Page:
    """The current plot: its window (par("usr")), labels, and what was drawn on it, in order."""

    def __init__(self, usr, xlab, ylab, main, margins=None):
        self.usr, self.xlab, self.ylab, self.main = usr, xlab, ylab, main
        # (the window the plot was drawn in: par(usr =) changes the coordinates of what is drawn next, not where
        # what was drawn already is, nor the axes)
        self.usr0 = usr
        self.items = []
        self.bare = False  # (a page whose plot() failed in plot.xy: started, with no axes, box or labels drawn)
        self.pty = "m"  # (par("pty") when the plot started: "s" makes its plot region square)
        # (par("mai") when the plot started, in inches (bottom, left, top, right): the plot region's margins; and a
        # margin line's height in inches, par("csi") times mex)
        self.margins = margins or (1.02, 0.82, 0.82, 0.42)
        self.line_in = 0.2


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
    if kind == "text":
        return ("text", [(fx(x), fy(y), s) for x, y, s in item[1]]) + tuple(item[2:])
    if kind == "axis":
        f = fx if item[1] in (1, 3) else fy
        ext = item[4]
        return ("axis", item[1], [f(t) for t in item[2]], item[3], None if ext is None else (f(ext[0]), f(ext[1])))
    if kind == "segments":
        return ("segments", [(fx(a), fy(b), fx(c), fy(d)) for a, b, c, d in item[1]]) + tuple(item[2:])
    if kind == "rect":
        return ("rect", [(fx(a), fy(b), fx(c), fy(d)) for a, b, c, d in item[1]]) + tuple(item[2:])
    if kind == "polygon":
        return ("polygon", [fx(x) for x in item[1]], [fy(y) for y in item[2]]) + tuple(item[3:])
    return item


def _new_page(sess, page):
    """page becomes the current plot: the next place of the page's layout (par(mfrow), par(mfcol)), or the first of a
    new page when the page is full or its layout was just set; a page the host hasn't been shown yet is shown
    first, as R shows each page."""
    p = _open(sess)
    if p["new"].data[0] or getattr(sess, "graphics_mfg", None) is not None:
        # (R then draws in the figure par(mfg =) named, or over the current plot (par(new = TRUE)): not modelled)
        raise NotSupported("a plot after par(mfg =) or par(new = TRUE)")
    # (a new plot lays its region out again: square if pty is "s" now)
    _relayout(sess)
    margins = _plot_margins(sess)
    if not all(math.isfinite(m) and m >= 0 for m in margins):
        raise NotSupported("a plot in a plot region (par(plt =), par(pin =)) outside its figure")
    page.margins = margins
    page.line_in = _CSI * p["cex"].data[0] * p["mex"].data[0]
    nr, nc, _ = _layout(sess)
    sheet = sess.graphics_sheet
    if sess.graphics_fresh or not sheet or len(sheet) >= nr * nc:
        show_figure(sess)
        sheet = sess.graphics_sheet = []
        sess.graphics_fresh = False
        # (the page keeps the layout it was started with: a later par(mfrow) applies to the next page)
        sess.graphics_sheet_layout = (nr, nc, getattr(sess, "graphics_bycol", False))
    sheet.append(page)
    sess.graphics_page = page
    sess.graphics_shown = False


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
        raise _error("need finite '%slim' values" % which, "plot.window(...)",
                     ["plot", "plot.default", "localWindow", "plot.window"])
    return xs[0], xs[1]


# R's palette (?palette: "R4", the default since R 4.0.0), for a number as a colour, as col2rgb(palette()) gives it
_PALETTE = ("#000000", "#DF536B", "#61D04F", "#2297E6", "#28E2E5", "#CD0BBC", "#F5C710", "#9E9E9E")


def _colour(v, fn, call_text, frames):
    """col as a CSS colour (one for every point), or None for R's default (the page's ink)."""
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
        return "none" if k == 0 else _PALETTE[(k - 1) % 8]
    if v.type != "character":
        raise NotSupported("%s(col =) of this kind of value" % fn)
    s = c.strip()
    if s.startswith("#") and len(s) in (7, 9) and all(ch in "0123456789abcdefABCDEF" for ch in s[1:]):
        return s
    if s.startswith("#") or s.lower() == "transparent":
        raise NotSupported("%s(col =) of this colour form" % fn)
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


# pch: R's plotting symbols (?points) as the renderer's markers, (marker, filled)
_PCH = {0: ("s", False), 1: ("o", False), 2: ("^", False), 3: ("+", True), 4: ("x", True), 15: ("s", True),
        16: ("o", True), 17: ("^", True), 19: ("o", True), 20: (".", True)}


def _pch(v, fn):
    if v is MISSING or v is NULL:
        return 1
    if isinstance(v, RVector) and v.type in ("integer", "double") and len(v.data) == 1 and v.data[0] in _PCH:
        return int(v.data[0])
    raise NotSupported("%s(pch =) other than one of %s" % (fn, ", ".join(str(k) for k in sorted(_PCH))))


def _style(args, fn, call_text, frames):
    cex = _number1(_arg(args, "cex"), "%s(cex =)" % fn, 1.0)
    lwd = _number1(_arg(args, "lwd"), "%s(lwd =)" % fn, 1.0)
    # (0 draws no symbol and a hairline, as R's; a symbol past a million pixels across is refused, never drawn
    # with an infinite radius)
    if not (cex == cex and 0 <= cex <= 1e5):
        raise NotSupported("%s(cex =) other than a number from 0 to 1e5" % fn)
    if not (lwd == lwd and 0 <= lwd < 1e5):
        raise NotSupported("%s(lwd =) other than a number from 0 to 1e5" % fn)
    if _arg(args, "bg") is not MISSING or _arg(args, "lty") is not MISSING:
        raise NotSupported("%s(bg =, lty =)" % fn)
    return {"col": _colour(_arg(args, "col"), fn, call_text, frames), "pch": _pch(_arg(args, "pch"), fn),
            "lwd": lwd, "cex": cex}


def _check_marker_lwd(style, t, fn):
    """A symbol's outline width isn't modelled yet: lwd other than 1 is refused where points are drawn."""
    if t in ("p", "b", "o") and style["cex"] > 0 and style["lwd"] != 1.0:
        raise NotSupported("%s(lwd =) other than 1 with points drawn" % fn)


def _xy(sess, call, args, fn, call_text, frames):
    """(xs, ys, whether y was given) for plot(x, y), points(x, y) and lines(x, y): y missing means x against its
    index; x alone may also be a list of x and y, a data frame or matrix of two columns (xy.coords)."""
    xs, ys, has_y, _ = _xy_labelled(call, args, fn, call_text, frames)
    return xs, ys, has_y


def _columns(x, fn, where):
    """x's two coordinates and their labels (as xy.coords names them, R 4.5.3 a black box), when x alone holds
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
        call_text, frames = _XY_COORDS.get(fn, (where, [fn, "xy.coords"]))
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
        # as xy.coords gives them, R 4.5.3)
        vals = _numbers(RVector(x.type, x.data), "%s(x =)" % fn)
        dn = x.attrs.get("dimnames")
        cn = dn.data[1] if isinstance(dn, RList) and len(dn.data) == 2 else NULL
        if isinstance(cn, RVector) and cn.type == "character" and len(cn.data) >= 2:
            if None in cn.data[:2]:
                raise NotSupported("%s() of a matrix with an NA column name" % fn)
            return vals[:n], vals[n:2 * n], (cn.data[0], cn.data[1], False)
        return vals[:n], vals[n:2 * n], ("[,1]", "[,2]", True)
    return None


def _coords(v, fn):
    """A list's x or y component as numbers: strings read as numbers (as as.numeric(), R 4.5.3's xy.coords), a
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


# (the call R names, and the stack, when xy.coords refuses x: R 4.5.3, a black box)
_XY_COORDS = {
    "plot": ("xy.coords(x, y, xlabel, ylabel, log)", ["plot", "plot.default", "xy.coords"]),
    "lines": ("xy.coords(x, y)", ["lines", "lines.default", "plot.xy", "xy.coords"]),
    "points": ("xy.coords(x, y)", ["points", "points.default", "plot.xy", "xy.coords"]),
    "text": ("xy.coords(x, y, recycle = TRUE, setLab = FALSE)", ["text", "text.default", "xy.coords"]),
    "polygon": ("xy.coords(x, y, setLab = FALSE)", ["polygon", "xy.coords"]),
}


def _xy_labelled(call, args, fn, call_text, frames, recycle=False):
    """_xy, and the labels xy.coords gives x alone holding both coordinates (None otherwise): (xlab, ylab, whether
    each is a suffix to x's expression); with recycle (text's), coordinates of different lengths recycled."""
    x, y = _arg(args, "x"), _arg(args, "y")
    if x is MISSING:
        raise NotSupported("%s() without x" % fn)
    if y is MISSING or y is NULL:
        cols = _columns(x, fn, "xy.coords(x, y, xlabel, ylabel, log)" if fn == "plot" else "xy.coords(x, y)")
        if cols is not None:
            xs, ys, labels = cols
            if len(xs) != len(ys):
                if recycle:
                    xs, ys = _recycled(xs, ys)
                else:
                    where, stack = _XY_COORDS.get(fn, ("xy.coords(x, y)", frames + ["xy.coords"]))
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
            raise _error("'x' and 'y' lengths differ", "xy.coords(x, y, xlabel, ylabel, log)",
                         ["plot", "plot.default", "xy.coords"])
        raise _error("'x' and 'y' lengths differ", "xy.coords(x, y)", frames + ["xy.coords"])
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
    e = _expression(call, formal, sig)
    if e is None:
        raise NotSupported("plot() of arguments passed through ... without xlab and ylab")
    return fmt.deparse(e)


def _type(args, default, fn, call_text, frames):
    t = _string1(_arg(args, "type"), "%s(type =)" % fn)
    if t is None:
        t = default
    if t == "":
        raise _error("invalid plot type", call_text, frames)
    if t not in ("p", "l", "b", "o", "n"):
        if t in ("h", "s", "S", "c"):
            raise NotSupported("%s(type = \"%s\")" % (fn, t))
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
    if not span < 1e307:
        # (a span this wide overflows the drawing's scale: refused, never drawn wrong)
        raise NotSupported("plot() of a %s range this wide" % which)
    if span < 2e-12 * max(1.0, abs(lo), abs(hi)):
        # (the renderer widens a span below 1e-12 of max(1, |lo|): refused, never drawn wider than R's)
        raise NotSupported("plot() of a %s range this narrow" % which)
    return lo, hi


# ------------------------------------------------------------------ the builtins

def _plot_sig():
    from .base import FORMALS
    return FORMALS["plot"]


def plot(sess, call, args):
    """plot(x, y, ...) of numbers: plot.default's points, lines or both."""
    frames = ["plot", "plot.default", "plot.xy"]
    from .values import RClosure, RBuiltin
    x = _arg(args, "x")
    if isinstance(x, (RClosure, RBuiltin)):
        return _plot_function(sess, call, args, x)
    own = ("x", "y", "type", "xlim", "ylim", "main", "xlab", "ylab")
    _check_dots(args, own, "plot")
    for n in ("log", "sub", "asp"):
        if _arg(args, n) is not MISSING:
            raise NotSupported("plot(%s =)" % n)
    for n in ("x", "y"):
        if has_class(_arg(args, n), "Date") or has_class(_arg(args, n), "difftime"):
            # (R 4.5.3 labels a Date axis with calendar dates, and its plot method for difftime isn't fitted)
            raise NotSupported("plot() of dates or time differences")
    xs, ys, has_y, labels = _xy_labelled(call, args, "plot", "plot.xy(xy, type, ...)", frames)
    sig = _plot_sig()
    xlab, ylab = _string1(_arg(args, "xlab"), "plot(xlab =)"), _string1(_arg(args, "ylab"), "plot(ylab =)")
    if labels is not None:
        # (x alone held both: a data frame's column names, else x's expression with $x and $y, or [,1] and [,2])
        xl, yl, suffix = labels
        if suffix:
            base = _label(call, "x", sig)
            xl, yl = base + xl, base + yl
        xlab = xl if xlab is None else xlab
        ylab = yl if ylab is None else ylab
    if xlab is None:
        xlab = _label(call, "x", sig) if has_y else "Index"
    if ylab is None:
        ylab = _label(call, "y" if has_y else "x", sig)
    pairs = [(x, y) for x, y in zip(xs, ys)]
    try:
        usr = (_window(_lim(_arg(args, "xlim"), "plot(xlim =)", "x"), xs, "x") +
               _window(_lim(_arg(args, "ylim"), "plot(ylim =)", "y"), ys, "y"))
    except RError:
        # (plot.window's error comes after plot.new: the device open and a new page started, blank, R 4.5.3)
        page = Page((0.0, 1.0, 0.0, 1.0), "", "", None)
        page.bare = True
        _new_page(sess, page)
        raise
    page = Page(usr, xlab, ylab, _string1(_arg(args, "main"), "plot(main =)"))
    # (R starts the new page before plot.xy checks the type and style (R 4.5.3, a black box: an error there leaves
    #  the new page current, bare, so a later points() draws on it): an R error from those checks does the same)
    try:
        t = _type(args, "p", "plot", "plot.xy(xy, type, ...)", frames)
        style = _style(args, "plot", "plot.xy(xy, type, ...)", frames)
    except RError:
        page.bare = True
        _new_page(sess, page)
        raise
    _check_marker_lwd(style, t, "plot")
    _new_page(sess, page)
    if t != "n":
        page.items.append(("xy", pairs, t, style))
    sess.visible = False
    return NULL


def _low_level(sess, call, args, fn, default_type):
    frames = [fn, fn + ".default", "plot.xy"]
    # (the call opens the device, also when it then fails for want of a plot (R 4.5.3: dev.off() after it closes it))
    _open(sess)
    page = _page(sess)
    _check_dots(args, ("x", "y", "type"), fn)
    xs, ys, _ = _xy(sess, call, args, fn, "plot.xy(xy.coords(x, y), type = type, ...)", frames)
    t = _type(args, default_type, fn, "plot.xy(xy.coords(x, y), type = type, ...)", frames)
    style = _style(args, fn, "plot.xy(xy.coords(x, y), type = type, ...)", frames)
    _check_marker_lwd(style, t, fn)
    if page is None:
        raise _error("plot.new has not been called yet", "plot.xy(xy.coords(x, y), type = type, ...)", frames)
    if t != "n":
        _add(sess, page, ("xy", list(zip(xs, ys)), t, style))
    sess.visible = False
    return NULL


def points(sess, call, args):
    """points(x, y, ...): points on the current plot."""
    return _low_level(sess, call, args, "points", "p")


def lines(sess, call, args):
    """lines(x, y, ...): a line through the points, on the current plot."""
    return _low_level(sess, call, args, "lines", "l")


def abline(sess, call, args):
    """abline(a, b, h, v, reg, coef, ...): straight lines on the current plot; a may be a fitted lm (its intercept
    and slope)."""
    frames = ["abline", "int_abline"]
    where = "int_abline(a = a, b = b, h = h, v = v, untf = untf, ...)"
    _check_dots(args, ("a", "b", "h", "v", "reg", "coef"), "abline")
    for n in ("reg", "coef", "untf"):
        if _arg(args, n) is not MISSING:
            raise NotSupported("abline(%s =)" % n)
    style = _style(args, "abline", where, frames)
    a, b = _arg(args, "a"), _arg(args, "b")
    lines = []
    if isinstance(a, RList):
        a, b, k = _lm_coef(a)
        if k > 2:
            sess.warn("only using the first two of %d regression coefficients" % k, call)
        lines.append(("ab", a, b))
    elif a is not MISSING and a is not NULL:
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
    _open(sess)
    page = _page(sess)
    if page is None:
        raise _error("plot.new has not been called yet", where, frames)
    for line in lines:
        if line[0] == "ab" and not all(e is not None and e == e and abs(e) != math.inf for e in line[1:]):
            raise _error("'a' and 'b' must be finite", where, frames)
    lines = [line for line in lines if line[0] == "ab" or (line[1] == line[1] and abs(line[1]) != math.inf)]
    for line in lines:
        _add(sess, page, ("line", line, style))
    sess.visible = False
    return NULL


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
        eps = (hi - lo) * 1e-10
        return [t for t in _graphics.nice_ticks(lo, hi)[0] if lo - eps <= t <= hi + eps]


def _ticks(lo, hi):
    """The axis ticks inside [lo, hi], as R's graphics engine chooses them."""
    # (pretty()'s values for the window with par("lab")'s 5 intervals, those inside it: R 4.5.3's axTicks, e.g.
    # 1, 1.5, ..., 4 for plot(1:4); its biases toward larger units, 0.8 and 1.7, fitted to the oracle's axTicks over 42
    # windows, every one the same)
    from .pretty import pretty_values
    eps = (hi - lo) * 1e-10
    return [0.0 if t == 0 else t for t in pretty_values(lo, hi, 5, high_u_bias=0.8, u5_bias=1.7) if lo - eps <= t <= hi + eps]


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
        panels.append((_panel(page), (c / nc, r / nr, 1.0 / nc, 1.0 / nr)))
    svg = G.render_svg(panels, _SIZE, _SIZE)
    return svg, G.describe_svg(svg)


def _render(page):
    return _render_sheet([page], 1, 1, False)


def _panel(page):
    G = _graphics
    usr = page.usr0
    x0, x1, y0, y1 = usr
    prims = []
    for item in page.items:
        if item[0] == "xy":
            _, pairs, t, style = item
            prims.extend(_xy_prims(G, pairs, t, style, usr))
        elif item[0] == "line":
            _, line, style = item
            prims.append(_line_prim(G, line, style, usr))
        else:
            prims.extend(_annotation_prims(G, item, page))
    if page.bare:
        opts = dict(xlabel="", ylabel="", xmin=x0, xmax=x1, ymin=y0, ymax=y1, frame=False, legend=False,
                    xticks=[], xticklabels=[], yticks=[], yticklabels=[], margins=0)
    else:
        xt, yt = _drawn_ticks(x0, x1), _drawn_ticks(y0, y1)
        xl, yl = _tick_labels(xt), _tick_labels(yt)
        # (a plot of graphics_plots.py's (hist, barplot, boxplot) may draw its own axes: (ticks, labels) for x and y,
        # None for the default; and no frame (hist, barplot))
        axes = getattr(page, "axes", None) or (None, None)
        if axes[0] is not None:
            xt, xl = axes[0]
        if axes[1] is not None:
            yt, yl = axes[1]
        opts = dict(xlabel=page.xlab, ylabel=page.ylab, xmin=x0, xmax=x1, ymin=y0, ymax=y1,
                    frame=getattr(page, "frame", True), legend=False, xticks=xt, xticklabels=xl, yticks=yt,
                    yticklabels=yl, margins=0)
    if page.main is not None and not page.bare:
        opts["title"] = page.main
    # (R's titles and labels are plain text: "$x$" keeps its dollars)
    opts["markup"] = _Literal()
    # (the plot region at least par("mai")'s margins in from the figure's edges, as R's: what is drawn in a margin
    # (mtext(), axis(), title()) has room there; a margin past 40% of the page held to that)
    b, l, t, r = (min(m * _PX_PER_IN, 0.4 * _SIZE) if m == m else 0.0 for m in page.margins)
    opts["margins_at_least"] = (l, t, r, b)
    return G.Panel(prims, **opts)


# (pixels per inch: R's 7-inch page drawn 504 pixels across)
_PX_PER_IN = _SIZE / 7.0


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
        return self._svg_at(P, p)


class _Axis(_graphics.Primitive):
    """axis(): its line from the first tick to the last along the side, the ticks (half a line long, outward:
    par("tcl")) and their labels a line out (par("mgp")[2])."""
    kind = "axis"

    def __init__(self, side, ticks, words, line_px, extent=None):
        super().__init__(clip=False)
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
        if ends:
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
                out.append(_MarginText(w, self.side, 1.0, self.line_px, at=t, fontsize=_TEXT_PX).svg(P))
        return "<g>%s</g>" % "".join(out)

    def describe(self):
        shown = [w for w in self.words if w]
        return "axis on side %d%s" % (self.side, (" (%s)" % ", ".join('"%s"' % w for w in shown)) if shown else "")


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


def _xy_prims(G, pairs, t, style, usr):
    color = style["col"]
    out = []
    width = style["lwd"] if style["lwd"] > 0 else 0.5
    if t == "b":
        # (type "b", R 4.5.3 read from its PDF output: each segment stops 0.1 inch short of both points, whatever
        # the symbols' size; one shorter than 0.2 inch isn't drawn, and one of exactly 0.2 inch is a stroke of no
        # length (a dot, with round ends); inches on R's default plot region, a hair of slack for rounding)
        sx, sy = usr[1] - usr[0], usr[3] - usr[2]
        for (x0, y0), (x1, y1) in zip(pairs, pairs[1:]):
            if None in (x0, y0, x1, y1):
                continue
            length = math.hypot((x1 - x0) / sx * _PLOT_IN[0], (y1 - y0) / sy * _PLOT_IN[1])
            if length < 2 * _GAP_IN * (1 - 1e-9):
                continue
            f = _GAP_IN / length
            out.append(G.Line([x0 + f * (x1 - x0), x1 - f * (x1 - x0)], [y0 + f * (y1 - y0), y1 - f * (y1 - y0)],
                              color=color, thickness=width))
    if t in ("l", "o"):
        # (a line breaks at a missing point, as R draws it)
        run = []
        for x, y in pairs + [(None, None)]:
            if x is None or y is None:
                if len(run) > 1:
                    out.append(G.Line([p[0] for p in run], [p[1] for p in run], color=color, thickness=width))
                run = []
            else:
                run.append((x, y))
    if t in ("p", "b", "o") and style["cex"] > 0:
        kept = [(x, y) for x, y in pairs if x is not None and y is not None]
        marker, filled = _PCH[style["pch"]]
        ink = color or "currentColor"
        out.append(G.Points([p[0] for p in kept], [p[1] for p in kept], marker=marker, size=3.5 * style["cex"],
                            color=ink if filled else "none", edgecolor=ink))
    return out


def _line_prim(G, line, style, usr):
    color, width = style["col"], (style["lwd"] if style["lwd"] > 0 else 0.5)
    if line[0] == "h":
        return G.AxLine(line[1], False, color=color, thickness=width)
    if line[0] == "v":
        return G.AxLine(line[1], True, color=color, thickness=width)
    _, a, b = line
    x0, x1 = usr[0], usr[1]
    return G.Line([x0, x1], [a + b * x0, a + b * x1], color=color, thickness=width)


def _plot_function(sess, call, args, f):
    """plot(f, from, to): plot.function's curve of f (its y argument is `from`); ylab f's expression for a named
    function, none for one written in place (R 4.5.3, read from its PostScript output)."""
    vals = {}
    for name, v in args:
        if name == "x" or v is MISSING:
            continue
        # (plot.function's formals are x, y (from), to: a third argument given by position, which plot's own
        #  formals read as type, is `to`)
        if name == "type" and not any(tag == "type" for tag, _ in call.args):
            name = "to"
        key = {"y": "from"}.get(name, name)
        if key not in ("from", "to", "n", "xlab", "ylab", "main", "col", "lwd", "ylim"):
            raise NotSupported("plot(%s =) of a function" % name)
        vals[key] = v
    e = _expression(call, "x", _plot_sig())
    if "ylab" not in vals:
        vals["ylab"] = _cv(e.name if isinstance(e, Sym) else "")
    return _curve(sess, call, e, vals, f)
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
    "mai": (_dv(1.02, 0.82, 0.82, 0.42), "num", 4, lambda v: all(e >= 0 for e in v), "margin"),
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
    # (where a y axis's labels sit: kept, as the margins are, our labels placed as R's default places them)
    "ylbias": (_dv(0.2), "num", 1, None, "margin"),
}
# (read only, the device's constants: R 4.5.3's values on Rscript's default device, 7 inches square)
_PAR_FIXED = {
    "din": _dv(7, 7), "cin": _dv(0.15, 0.2), "cra": _dv(10.8, 14.4),
}
_DIN = 7.0
# (derived from the layout, the margins and the plot, and their lengths: settable, see par())
_PAR_DERIVED = {"fig": 4, "fin": 2, "pin": 2, "plt": 4, "mfg": 4, "omd": 4, "xaxp": 3, "yaxp": 3}
# (par()'s names, in R 4.5.3's order; par(no.readonly = TRUE) leaves out the read-only ones)
_PAR_ORDER = (
    "xlog", "ylog", "adj", "ann", "ask", "bg", "bty", "cex", "cex.axis", "cex.lab", "cex.main", "cex.sub", "cin",
    "col", "col.axis", "col.lab", "col.main", "col.sub", "cra", "crt", "csi", "cxy", "din", "err", "family", "fg",
    "fig", "fin", "font", "font.axis", "font.lab", "font.main", "font.sub", "lab", "las", "lend", "lheight", "ljoin",
    "lmitre", "lty", "lwd", "mai", "mar", "mex", "mfcol", "mfg", "mfrow", "mgp", "mkh", "new", "oma", "omd", "omi",
    "page", "pch", "pin", "plt", "ps", "pty", "smo", "srt", "tck", "tcl", "usr", "xaxp", "xaxs", "xaxt", "xpd",
    "yaxp", "yaxs", "yaxt", "ylbias",
)


def _open(sess):
    """The device, opened if it isn't: Rscript's is opened by the first graphics call, whatever it is."""
    if not getattr(sess, "graphics_open", False):
        sess.graphics_open = True
        sess.graphics_par = {k: v[0] for k, v in _PAR.items()}
        sess.graphics_sheet = []
        sess.graphics_fresh = False
        sess.graphics_bycol = False
        # (the unit each pair of margins was last set in, "lines" (mar, oma) or "inches" (mai, omi): when mex or
        # cex changes, the other follows, R 4.5.3 a black box)
        sess.graphics_units = {"mar": "lines", "oma": "lines"}
        # (par("usr") set before any plot)
        sess.graphics_usr = (0.0, 1.0, 0.0, 1.0)
        # (the plot region: from the margins, made square when pty was "s" as it was last laid out; or as par(plt =)
        # or par(pin =) set it, until the margins are set again)
        sess.graphics_region = ("mai", False)
        # (the figure par(mfg =) named, until a layout or a plot)
        sess.graphics_mfg = None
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
    """(rows, columns, by column) of the page's plots: par(mfrow) or par(mfcol), whichever was set last."""
    p = _open(sess)
    nr, nc = p["mfrow"].data
    return nr, nc, getattr(sess, "graphics_bycol", False)


def _par_value(sess, name):
    """par(name)'s value, or None for a name that isn't a graphical parameter."""
    p = _open(sess)
    if name == "usr":
        page = _page(sess)
        return _dv(*(page.usr if page is not None else sess.graphics_usr))
    if name in p:
        return p[name]
    if name == "csi":
        # (the line height in inches, scaled with cex: 0.2 at cex 1, 0.166 at a 2 x 2 layout's 0.83)
        return _dv(_CSI * p["cex"].data[0])
    if name == "page":
        # (whether the next plot starts a new page: none drawn yet, the page full, or its layout just set)
        nr, nc, _ = _layout(sess)
        sheet = sess.graphics_sheet
        return _lv(bool(sess.graphics_fresh or not sheet or len(sheet) >= nr * nc))
    if name in _PAR_FIXED:
        return _PAR_FIXED[name]
    if name in _PAR_DERIVED or name == "cxy":
        return _derived(sess, name)
    return None


def _cell(sess):
    """(row, column) of the current figure in the layout: the one par(mfg =) named; else the last plot's place, or the
    layout's last place when the next plot starts a new page's first (R 4.5.3, a black box: par("mfg") after
    par(mfrow = c(2, 2)) is 2 2 2 2)."""
    if getattr(sess, "graphics_mfg", None) is not None:
        return sess.graphics_mfg
    nr, nc, bycol = _layout(sess)
    sheet = sess.graphics_sheet
    k = len(sheet) - 1 if sheet and not sess.graphics_fresh else nr * nc - 1
    k = min(k, nr * nc - 1)
    return (k % nr + 1, k // nr + 1) if bycol else (k // nc + 1, k % nc + 1)


def _fig_size(sess):
    """(width, height) of the current figure in inches: its part of the inner region (the device less the outer
    margins), as the layout or par(fig =) gives it."""
    p = sess.graphics_par
    nr, nc, _ = _layout(sess)
    ob, ol, ot, orr = p["omi"].data
    reg = getattr(sess, "graphics_figreg", None)
    if reg is not None:
        return (reg[1] - reg[0]) * (_DIN - ol - orr), (reg[3] - reg[2]) * (_DIN - ob - ot)
    return (_DIN - ol - orr) / nc, (_DIN - ob - ot) / nr


def _relayout(sess, reset=False):
    """The plot region laid out again, as R's is when the margins, the layout, the figure or the outer margins change,
    or a plot starts: from the margins (reset: as they were just set, over any par(plt =) or par(pin =)), square if
    pty is "s" now; and the margins in lines and inches agreeing with the current cex and mex."""
    _sync_margins(sess)
    if reset or sess.graphics_region[0] == "mai":
        sess.graphics_region = ("mai", sess.graphics_par["pty"].data[0] == "s")


def _plt(sess):
    """par("plt"): the plot region as fractions of the figure (x0, x1, y0, y1)."""
    kind, v = sess.graphics_region
    if kind == "plt":
        return tuple(v)
    fw, fh = _fig_size(sess)
    if kind == "pin":
        # (the size set, centred in the figure)
        w, h = v
        return (_ratio(fw - w, 2 * fw), _ratio(fw + w, 2 * fw), _ratio(fh - h, 2 * fh), _ratio(fh + h, 2 * fh))
    mb, ml, mt, mr = sess.graphics_par["mai"].data
    if v:
        # (square: the smaller side of the margins' region, centred in it, R 4.5.3: par(pty = "s"); par(mar =
        # c(1, 2, 3, 4)) gives plt 0.0571 0.886 0.0571 0.886)
        w, h = fw - ml - mr, fh - mb - mt
        side = min(w, h)
        ml, mb = ml + (w - side) / 2, mb + (h - side) / 2
        mr, mt = fw - ml - side, fh - mb - side
    return (_ratio(ml, fw), _ratio(fw - mr, fw), _ratio(mb, fh), _ratio(fh - mt, fh))


def _pin(sess):
    kind, v = sess.graphics_region
    if kind == "pin":
        return tuple(v)
    # (the region's fractions times the figure's size: a figure of no width gives NaN, R 4.5.3)
    x0, x1, y0, y1 = _plt(sess)
    fw, fh = _fig_size(sess)
    return ((x1 - x0) * fw, (y1 - y0) * fh)


def _plot_margins(sess):
    """(bottom, left, top, right): the plot region's margins in the figure, in inches, as the plot is drawn."""
    x0, x1, y0, y1 = _plt(sess)
    fw, fh = _fig_size(sess)
    return (y0 * fh, x0 * fw, (1 - y1) * fh, (1 - x1) * fw)


def _derived(sess, name):
    """A parameter derived from the layout, the outer and figure margins and the window, as R 4.5.3 reports it on
    Rscript's 7-inch device (a black box): the figure's region (fig, in the inner region) and size (fin), the plot's
    size (pin) and region (plt), the inner region (omd), the figure's place (mfg), a character's size in user units
    (cxy), and the axes' tick ranges (xaxp, yaxp)."""
    p = sess.graphics_par
    nr, nc, _ = _layout(sess)
    i, j = _cell(sess)
    # (a figure region set by par(fig =) inside a par() call, before the layout set after it)
    reg = getattr(sess, "graphics_figreg", None)
    if name == "mfg":
        return _iv(1, 1, 1, 1) if reg is not None else _iv(i, j, nr, nc)
    if name == "fig":
        return _dv(*reg) if reg is not None else _dv((j - 1) / nc, j / nc, (nr - i) / nr, (nr - i + 1) / nr)
    ob, ol, ot, orr = p["omi"].data
    if name == "omd":
        return _dv(ol / _DIN, (_DIN - orr) / _DIN, ob / _DIN, (_DIN - ot) / _DIN)
    if name == "fin":
        return _dv(*_fig_size(sess))
    page = _page(sess)
    u = page.usr if page is not None else sess.graphics_usr
    if name in ("xaxp", "yaxp"):
        lo, hi = (u[0], u[1]) if name == "xaxp" else (u[2], u[3])
        if lo > hi:
            # (a reversed window's tick range (R 4.5.3: par(usr = c(10, 0, 100, 0)) gives 0 0 1) isn't modelled, as
            # its ticks aren't)
            raise NotSupported("par(\"%s\") in a reversed window" % name)
        t = _ticks(lo, hi)
        return _dv(t[0], t[-1], len(t) - 1) if t else _dv(lo, hi, 5)
    if name == "pin":
        return _dv(*_pin(sess))
    if name == "plt":
        return _dv(*_plt(sess))
    # (cxy: par("cin") over the plot's size, in user units; a plot of no width gives Inf, R 4.5.3)
    w, h = _pin(sess)
    cin = _PAR_FIXED["cin"].data
    return _dv(_ratio(cin[0], w) * (u[1] - u[0]), _ratio(cin[1], h) * (u[3] - u[2]))


# (read only: setting one is R's warning, and its value is returned unchanged)
_PAR_READ_ONLY = ("cin", "cra", "csi", "cxy", "din", "page")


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
    kept, the other converted through the device's units, as R's are (72 to the inch, a line mex * cex * 14.4 of
    them): past a double's range Inf, and Inf over Inf NaN (R 4.5.3: par(mai = rep(1e308, 4)); par(mex = 1e308) gives
    a NaN mar; par(mai = rep(1, 4)); par(mex = 1e308) a 0 mar)."""
    p = sess.graphics_par
    cex, mex = p["cex"].data[0], p["mex"].data[0]
    line = mex * cex * _LINE_UNITS
    for lines, inches in (("mar", "mai"), ("oma", "omi")):
        if sess.graphics_units[lines] == "lines":
            p[inches] = _dv(*[_ratio(e * line, _UNITS_PER_IN) for e in p[lines].data])
        else:
            p[lines] = _dv(*[_ratio(e * _UNITS_PER_IN, line) for e in p[inches].data])


# (the device's units: 72 to the inch, and a line of text at cex 1 and mex 1 14.4 of them, par("csi") 0.2 inches)
_UNITS_PER_IN, _LINE_UNITS = 72.0, 14.4


def _ratio(a, b):
    """a / b as a double's: a zero b gives Inf (NaN for a zero or NaN a), Inf over Inf NaN."""
    if b == 0:
        return math.nan if a == 0 or a != a else math.copysign(math.inf, a)
    return a / b


def _par_name(n):
    return "NA" if n is None else n


def _layout_cex(nr, nc):
    """The base cex a layout sets, as ?par says: 0.83 for two rows and two columns, 0.66 for three or more of
    either, else 1."""
    return 0.66 if max(nr, nc) >= 3 else 0.83 if (nr, nc) == (2, 2) else 1.0


def _par_state(sess):
    page = _page(sess)
    return (dict(sess.graphics_par), dict(sess.graphics_units), sess.graphics_bycol, sess.graphics_fresh,
            sess.graphics_usr, sess.graphics_region, sess.graphics_mfg, page, page.usr if page is not None else None)


def _par_restore(sess, state):
    (par_, units, sess.graphics_bycol, sess.graphics_fresh, sess.graphics_usr, sess.graphics_region,
     sess.graphics_mfg, page, usr) = state
    sess.graphics_par.clear()
    sess.graphics_par.update(par_)
    sess.graphics_units = units
    if page is not None:
        page.usr = usr


def _close_to(a, b):
    return len(a) == len(b) and all(x is not None and y is not None and abs(x - y) <= 1e-9 * max(1.0, abs(y))
                                    for x, y in zip(a, b))


def _set_mfg(sess, call, v):
    """par(mfg =): the figure to draw in next, c(i, j) or c(i, j, nr, nc) (nr and nc must be the layout's, else
    ignored with R's warning); par("new") becomes TRUE, as R's. Validated as R 4.5.3 validates it (a black box)."""
    vals = _numbers(v, "par(mfg =)")
    if len(vals) not in (2, 4):
        raise RError("parameter \"mfg\" has the wrong length", call)
    if any(e is None or e != e or abs(e) == math.inf or int(e) < 1 for e in vals):
        raise RError("invalid value specified for graphical parameter \"mfg\"", call)
    vals = [int(e) for e in vals]
    nr, nc, _ = _layout(sess)
    if vals[0] > nr:
        raise RError("parameter \"i\" in \"mfg\" is out of range", call)
    if vals[1] > nc:
        raise RError("parameter \"j\" in \"mfg\" is out of range", call)
    if len(vals) == 4:
        if vals[2] != nr:
            sess.warn("value of 'nr' in \"mfg\" is wrong and will be ignored", call)
        if vals[3] != nc:
            sess.warn("value of 'nc' in \"mfg\" is wrong and will be ignored", call)
    sess.graphics_mfg = (vals[0], vals[1])
    sess.graphics_figreg = None
    sess.graphics_par["new"] = _lv(True)
    _relayout(sess)


def par(sess, call, args):
    """par(): the device's graphical parameters, all of them (par(), par(no.readonly = TRUE), in R's order), read
    (par("mfrow"), par(c("mfrow", "mar"))) or set (par(mfrow = c(2, 1)), par(oldpar)); setting returns the old values,
    invisibly, so par(old) restores them."""
    _open(sess)
    if any(name == "no.readonly" for name, _ in args):
        if len(args) != 1:
            raise NotSupported("par(no.readonly =) with other arguments")
        v = args[0][1]
        if not (isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None):
            raise NotSupported("par(no.readonly =) other than TRUE or FALSE")
        args = []
        no_readonly = v.data[0]
    else:
        no_readonly = False
    if not args:
        names = [n for n in _PAR_ORDER if not (no_readonly and n in _PAR_READ_ONLY)]
        vals = [_par_value(sess, n) for n in names]
        sess.visible = True
        return RList(vals, {"names": _cv(*names)})
    sets, gets = [], []
    for i, (name, v) in enumerate(args, 1):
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
    # (a refusal undoes the whole call; R's own errors leave what was set before them set, as R's)
    state = _par_state(sess)
    # (the derived parameters set, checked once every setting is made: par(oldpar) sets fin before omi and pin before
    # mai, R 4.5.3 a black box; and the drawing ones, whose values must be the ones drawn: a layout's base cex, else
    # the default)
    pending, drawn, layout_at = [], [], [-1]

    def check():
        """What the call leaves set, checked: a drawing parameter at a value other than the one drawn, or a figure's
        part of the page, isn't modelled (refused, the whole call undone)."""
        for name in drawn:
            nr, nc = p["mfrow"].data
            model = _dv(_layout_cex(nr, nc)) if name == "cex" else _PAR[name][0]
            # (tck NaN is drawn as its default NA is, with tcl's ticks)
            if name == "tck" and p[name].data[0] is not None and p[name].data[0] != p[name].data[0]:
                continue
            if not _same(p[name], model):
                raise NotSupported("par(%s =) other than its current value" % name)
        for at, name, vals in pending:
            # (a layout set after the figure's region or size makes them anew, as R's par(oldpar) does; else each
            # must be what the other settings leave it: setting the figure's part of the page isn't modelled)
            if name in ("fig", "fin") and layout_at[0] > at:
                continue
            if getattr(sess, "graphics_figreg", None) is not None or not _close_to(vals, _derived(sess, name).data):
                raise NotSupported("par(%s =) other than the value the other settings give it" % name)

    try:
        for at, (name, v) in enumerate(sets):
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
            if name == "mfg":
                out_names.append(name)
                out_vals.append(_par_value(sess, name))
                _set_mfg(sess, call, v)
                continue
            if name in _PAR_DERIVED:
                vals = _numbers(v, "par(%s =)" % name)
                if len(vals) != _PAR_DERIVED[name]:
                    raise RError("graphical parameter \"%s\" has the wrong length" % name, call)
                if any(e is None or e != e or abs(e) == math.inf for e in vals):
                    raise RError("invalid value specified for graphical parameter \"%s\"" % name, call)
                if name == "fig" and not (0 <= vals[0] < vals[1] <= 1 and 0 <= vals[2] < vals[3] <= 1):
                    raise RError("invalid value specified for graphical parameter \"fig\"", call)
                if name in ("pin", "plt") and any(e < 0 for e in vals):
                    raise RError("invalid value specified for graphical parameter \"%s\"" % name, call)
                out_names.append(name)
                out_vals.append(_par_value(sess, name))
                if name == "fig":
                    # (one figure, as R makes it, the next plot starting a new page; cex and mex stay. Its region
                    # is the whole inner region, or, until a layout set after it in this call, part of it)
                    p["mfrow"] = p["mfcol"] = _iv(1, 1)
                    sess.graphics_bycol = False
                    sess.graphics_fresh = True
                    sess.graphics_mfg = None
                    sess.graphics_figreg = None if vals == [0.0, 1.0, 0.0, 1.0] else tuple(vals)
                    _relayout(sess)
                elif name in ("pin", "plt"):
                    # (the plot region as set, kept until the margins are set: R 4.5.3, par(plt =) then par(mfrow =),
                    # par(mex =), par(oma =) or a plot keeps it, par(mar =) lays it out from the margins again)
                    _sync_margins(sess)
                    sess.graphics_region = (name, tuple(vals))
                    continue
                pending.append((at, name, vals))
                continue
            if name not in _PAR:
                if name in _PAR_READ_ONLY:
                    sess.warn("graphical parameter \"%s\" cannot be set" % name, call)
                    out_names.append(name)
                    out_vals.append(_par_value(sess, name))
                    continue
                sess.warn("\"%s\" is not a graphical parameter" % _par_name(name), call)
                out_names.append(name)
                out_vals.append(NULL)
                continue
            if name == "tck" and isinstance(v, RVector) and v.type in ("logical", "double", "integer") \
                    and len(v.data) == 1 and (v.data[0] is None or v.data[0] != v.data[0]):
                # (NA: the default, tcl's ticks; NaN kept as NaN, as R's)
                problem, value = None, _dv(v.data[0] if v.type == "double" else None)
            else:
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
            if role == "draw" and name != "new":
                drawn.append(name)
            p[name] = value
            if role == "layout":
                # (mfrow and mfcol are one setting, read either way; the next plot starts a new page. A layout sets
                # the base cex, and mex goes back to 1; the margins follow (R 4.5.3, a black box))
                layout_at[0] = at
                sess.graphics_figreg = None
                sess.graphics_mfg = None
                other = "mfcol" if name == "mfrow" else "mfrow"
                p[other] = value
                sess.graphics_bycol = name == "mfcol"
                sess.graphics_fresh = True
                nr, nc = value.data
                p["cex"] = _dv(_layout_cex(nr, nc))
                p["mex"] = _dv(1)
                _relayout(sess)
            elif name in ("mar", "mai", "oma", "omi", "mex"):
                if name in ("mar", "oma"):
                    sess.graphics_units[name] = "lines"
                elif name in ("mai", "omi"):
                    sess.graphics_units["mar" if name == "mai" else "oma"] = "inches"
                _relayout(sess, reset=name in ("mar", "mai"))
        check()
    except NotSupported:
        _par_restore(sess, state)
        raise
    except RError:
        # (R's error leaves what was set before it set; when that is what a refusal would undo (R 4.5.3:
        # par(cex = 2, mar = -1) leaves cex 2), the call is refused and undone instead)
        try:
            check()
        except NotSupported:
            _par_restore(sess, state)
            raise
        raise
    finally:
        sess.graphics_figreg = None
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

_TEXT_PX = 12.0


def _current(sess, call):
    """The current plot (the device opened first, as R's call opens it), or R's error."""
    _open(sess)
    page = _page(sess)
    if page is None:
        raise RError("plot.new has not been called yet", call)
    return page


def _strings(v, what, na="NA"):
    """A vector's elements as text, as as.character() writes them (numbers as R prints each alone); an NA as `na`."""
    if isinstance(v, RVector) and v.type == "character":
        return [na if e is None else e for e in v.data]
    if isinstance(v, RVector) and v.type in ("integer", "double", "logical") and (not v.attrs or set(v.attrs) <= {"names"}):
        return [na if e is None else fmt.format_elements(RVector(v.type, [e]), False)[0].strip() for e in v.data]
    raise NotSupported("%s of this kind of value" % what)


def _drawn(sess, page, item):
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
    # (xy.coords(recycle = TRUE): coordinates of different lengths are recycled to the longer, R 4.5.3)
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
    return _drawn(sess, page, ("text", pts, adj[0], cex, _plain_col(args, "text", fmt.deparse(Lang(sym("text.default"), call.args)), ["text", "text.default"])))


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


def title(sess, call, args):
    """title(main, sub, xlab, ylab): the plot's titles and labels, drawn over its own."""
    _only(args, ("main", "sub", "xlab", "ylab"), "title")
    page = _current(sess, call)
    for name in ("main", "sub", "xlab", "ylab"):
        v = _arg(args, name)
        if v not in (MISSING, NULL):
            s = _string1(v, "title(%s =)" % name)
            if name == "main":
                page.main = s if page.main is None else page.main + "\n" + s
            elif name == "sub":
                _add(sess, page, ("mtext", [s], 1, 4.0, 0.5, None))
            else:
                # (drawn where the plot's own label is, at line 3 (par("mgp")[1]), over it: both show, as R draws
                # them, R 4.5.3)
                _add(sess, page, ("mtext", [s], 1 if name == "xlab" else 2, 3.0, 0.5, None))
    sess.graphics_shown = False
    sess.visible = False
    return NULL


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
    at = _arg(args, "at")
    if at in (MISSING, NULL):
        if lo > hi:
            # (R's default ticks in a reversed window (par(usr = c(4, 1, 4, 1)): 2 and 2, R 4.5.3) aren't modelled
            # yet, as plot()'s reversed limits aren't: refused, never the ticks of the window put in order)
            raise NotSupported("axis() without at in a reversed window")
        ticks = _ticks(lo, hi)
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
    if labels in (MISSING, NULL) or (isinstance(labels, RVector) and labels.type == "logical" and labels.data == [True]):
        words = _tick_labels(ticks) if ticks else []
    elif isinstance(labels, RVector) and labels.type == "logical" and labels.data == [False]:
        words = [""] * len(ticks)
    else:
        words = _strings(labels, "axis(labels =)", na=None)
        if len(words) != len(value):
            raise RError("'at' and 'labels' lengths differ, %d != %d" % (len(value), len(words)), call)
        if at not in (MISSING, NULL):
            # (each label with its position, as given; drawn in the positions' order)
            raw = _numbers(at, "axis(at =)")
            pairs = sorted(((e, w) for e, w in zip(raw, words) if e is not None and e == e and abs(e) != math.inf),
                           key=lambda p: p[0])
            words = [w for _, w in pairs]
    # (drawn: the ticks inside the window, with their labels (formatted with the others, R 4.5.3: at = c(0.5, 2, 3)
    # labels 2.0 and 3.0); the line from the lowest position to the highest, clipped to the window)
    wlo, whi = min(lo, hi), max(lo, hi)
    fuzz = (whi - wlo) * 1e-10 if math.isfinite(whi - wlo) else 0.0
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
    if code:
        # (an arrow of no length has no direction: R skips it, with its warning, R 4.5.3; measured in inches on
        # the plot region)
        sx, sy = page.usr[1] - page.usr[0], page.usr[3] - page.usr[2]
        kept = [q for q in quads if math.hypot((q[2] - q[0]) / sx * _PLOT_IN[0], (q[3] - q[1]) / sy * _PLOT_IN[1]) > 1e-3]
        if len(kept) < len(quads):
            sess.warn("zero-length arrow is of indeterminate angle and so skipped", call)
        quads = kept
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
    from .eval import force_arg
    vals = {}
    expr = None
    for name, v in args:
        if name == "expr":
            expr = v.expr
        elif name in ("from", "to", "n", "add", "type", "xlab", "ylab", "main", "col", "lwd", "xlim", "ylim"):
            vals[name] = force_arg(sess, v)
        elif name is not None and v is not MISSING:
            raise NotSupported("curve(%s =)" % name)
    return _curve(sess, call, expr, vals, None)


def _mentions(e, name):
    """Whether the expression uses the variable `name` anywhere."""
    from .values import Lang
    if isinstance(e, Sym):
        return e.name == name
    if isinstance(e, Lang):
        return _mentions(e.fn, name) or any(_mentions(v, name) for _, v in e.args)
    return False


def _seq_error(message):
    # (curve's points are seq.int(from, to, length.out = n)'s: its errors, under curve, R 4.5.3)
    return _error(message, "seq.int(from, to, length.out = n)", ["curve"])


def _curve(sess, call, expr, vals, fn_value):
    add = vals.get("add", MISSING)
    if add is MISSING or add is NULL:
        add = False
    elif isinstance(add, RVector) and add.type == "logical" and len(add.data) == 1:
        add = "na" if add.data[0] is None else add.data[0]
    else:
        raise NotSupported("curve(add =) other than TRUE, FALSE or NA")
    if add is not False and not getattr(sess, "graphics_open", False):
        # (?curve: add is taken as FALSE, with a warning, when no device is open)
        sess.warn("'add' will be ignored as there is no existing plot", call)
        add = False
    n = _one(vals.get("n", MISSING), "curve(n =)", 101.0)
    # (from and to: NA is seq's "must be a finite number", below)
    lo = _one(vals.get("from", MISSING), "curve(from =)", None)
    hi = _one(vals.get("to", MISSING), "curve(to =)", None)
    lo = math.nan if lo is None and vals.get("from", MISSING) not in (MISSING, NULL) else lo
    hi = math.nan if hi is None and vals.get("to", MISSING) not in (MISSING, NULL) else hi
    xlim = _lim(vals.get("xlim", MISSING), "curve(xlim =)", "x")
    if xlim is not None:
        # (from and to default to xlim's ends, and the plot's x range is xlim's; xlim before the current plot's range, with add too, R 4.5.3)
        lo = xlim[0] if lo is None else lo
        hi = xlim[1] if hi is None else hi
    page = _page(sess)
    if add is not False and page is not None:
        # (the current plot's x range: par("usr") without the 4% xaxs = "r" added at each end, so the curve spans
        # the plotted data (R 4.5.3: plot(c(0, 10), ...); curve(sqrt, add = TRUE) runs from 0 to 10); with add = NA,
        # the defaults of a new plot)
        trim = (page.usr[1] - page.usr[0]) * 0.04 / 1.08
        lo = page.usr[0] + trim if lo is None else lo
        hi = page.usr[1] - trim if hi is None else hi
    elif add == "na":
        raise NotSupported("curve(add = NA) without a plot")
    lo = 0.0 if lo is None else lo
    hi = 1.0 if hi is None else hi
    for v, which in ((lo, "from"), (hi, "to")):
        if not math.isfinite(v):
            raise _seq_error("'%s' must be a finite number" % which)
    if n is None or not math.isfinite(n):
        raise _seq_error("'length.out' must be a finite number")
    if n < 0:
        raise _seq_error("'length.out' must be a non-negative number")
    # (seq's length.out rounded up: n = 2.5 is 3 points, R 4.5.3)
    n = int(math.ceil(n))
    if n < 1:
        raise NotSupported("curve(n =) below 1")
    if n > 2 ** 31 - 1:
        raise NotSupported("curve(n =) past the integer range")
    from . import mem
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
            err.frames = ["curve", "eval", "eval"]
            raise err
    elif fn_value is None and not _mentions(expr, "x"):
        raise RError("'expr' must be a function, or a call or an expression containing 'x'", call)
    ylab_text = fmt.deparse(expr) + "(x)" if fn_value is not None and isinstance(expr, Sym) else (fmt.deparse(expr) if expr is not None else "y")
    if add is True:
        where, frames = "plot.xy(xy.coords(x, y), type = type, ...)", ["curve", "lines", "lines.default", "plot.xy"]
    else:
        where, frames = "plot.xy(xy, type, ...)", ["curve", "plot", "plot.default", "plot.xy"]

    def run():
      # (its n points, their values and pairs reserved before anything is built (§8.5), inside the generator, so
      # an error or a Stop anywhere after gives them back)
      with reservation:
        if n == 1:
            xs = [lo]
        else:
            xs = [lo + (hi - lo) * i / (n - 1) for i in range(n)]
            xs[-1] = hi
        xv = RVector("double", xs)
        if fn_value is not None:
            from .eval import Callback
            y = yield Callback.call(fn_value, [(None, xv)])
        else:
            sess.scopes.append(({"x": xv}, len(sess.stacks)))
            try:
                y = sess.evaluate(expr)
            finally:
                sess.scopes.pop()
        ys = _numbers(y, "curve() of this kind of value")
        if len(ys) != n:
            raise RError("'expr' did not evaluate to an object of length 'n'", call)
        style = {"col": _colour(vals.get("col", MISSING), "curve", where, frames), "pch": 1,
                 "lwd": _number1(vals.get("lwd", MISSING), "curve(lwd =)", 1.0), "cex": 1.0}
        pairs = list(zip(xs, ys))
        if add is True:
            page = _current(sess, call) if _page(sess) is not None else None
            if page is None:
                raise _error("plot.new has not been called yet", where, frames)
            t = _type(list(vals.items()), "l", "curve", where, frames)
            _check_marker_lwd(style, t, "curve")
            if t != "n":
                _add(sess, page, ("xy", pairs, t, style))
        else:
            usr = (_window(xlim, xs, "x") + _window(_lim(vals.get("ylim", MISSING), "curve(ylim =)", "y"), ys, "y"))
            xlab = _string1(vals.get("xlab", MISSING), "curve(xlab =)")
            ylab = _string1(vals.get("ylab", MISSING), "curve(ylab =)")
            xlab = "x" if xlab is None else xlab
            ylab = ylab_text if ylab is None else ylab
            page = Page(usr, xlab, ylab, _string1(vals.get("main", MISSING), "curve(main =)"))
            # (the page starts before plot.xy checks the type, as plot()'s: an error there leaves it bare)
            try:
                t = _type(list(vals.items()), "l", "curve", where, frames)
            except RError:
                page.bare = True
                _new_page(sess, page)
                raise
            _check_marker_lwd(style, t, "curve")
            _new_page(sess, page)
            if t != "n":
                page.items.append(("xy", pairs, t, style))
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
        _, pts, adj, cex, col = item
        align = "left" if adj <= 0.25 else "right" if adj >= 0.75 else "center"
        return [G.Text(s, x, y, color=col, fontsize=_TEXT_PX * cex, horizontal_alignment=align, no_bbox=True)
                for x, y, s in pts if x is not None and y is not None]
    if kind == "mtext":
        _, words, side, line, adj, col = item
        align = "left" if adj <= 0.25 else "right" if adj >= 0.75 else "center"
        return [_MarginText(s, side, line, lh, adj=adj, color=col, fontsize=_TEXT_PX, horizontal_alignment=align)
                for s in words if s is not None]
    if kind == "axis":
        _, side, ticks, words, extent = item
        return [_Axis(side, ticks, words, lh, extent)]
    if kind == "box":
        return [_Box()]
    if kind == "segments":
        _, quads, col, code, lwd, length, angle = item
        width = lwd if lwd > 0 else 0.5
        if not quads:
            return []
        if code == 0:
            return [G.Segments([((a, b), (c, d)) for a, b, c, d in quads], color=col or "currentColor", thickness=width)]
        return [_Arrows(quads, code, length * _PX_PER_IN, angle, col, width)]
    if kind == "rect":
        _, boxes, fill, border = item
        if not boxes:
            return []
        return [G.Rects([(min(l, r), min(b, t), abs(r - l), abs(t - b)) for l, b, r, t in boxes],
                        color=fill or "none", edgecolor=border or "currentColor")]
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


ENTRIES = {"plot": plot, "points": points, "lines": lines, "abline": abline, "par": par, "dev.off": dev_off,
           "graphics.off": graphics_off, "text": text, "mtext": mtext, "title": title, "axis": axis, "box": box,
           "segments": segments, "arrows": arrows, "rect": rect, "polygon": polygon, "curve": curve}
