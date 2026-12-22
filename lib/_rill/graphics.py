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

from . import fmt, mem
from .args import Closure, DOTS, match
from .eval import NotSupported, RError, MISSING
from .values import NULL, Lang, RList, RVector, Sym, has_class, sym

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


def _limits(args, fn, pairs, call_text, frames):
    """fn's limits, read in pairs (its argument, the axis R's plot.window() names) in the order R checks them, where
    fn calls plot.window() itself, as call_text from frames."""
    out = []
    for name, axis in pairs:
        try:
            out.append(_lim(_arg(args, name), "%s(%s =)" % (fn, name), axis))
        except RError as e:
            raise _error(e.message, call_text, frames + ["plot.window"])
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
        self.bare = False  # (a page whose plot() failed in plot.xy: started, with no axes, box or labels drawn)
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
    return _map_annotation(item, fx, fy)


def _map_annotation(item, fx, fy):
    kind = item[0]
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
    """page becomes the current plot in the next slot of layout(), par(mfrow) or par(mfcol), or the first of a
    new page when the page is full or its layout was just set; a page the host hasn't been shown yet is shown
    first, as R shows each page."""
    p = _open(sess)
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
_PCH = {0: ("s", False), 1: ("o", False), 2: ("^", False), 3: ("+", True), 4: ("x", True),
        5: ("D", False), 6: ("v", False), 15: ("s", True), 16: ("o", True), 17: ("^", True),
        18: ("D", True), 19: ("o", True), 20: (".", True)}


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
            # (an NA name (None) is refused only where it would label an axis, in plot(): an xlab or ylab given
            # instead is drawn)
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
    # (deparse1(substitute(x)), as ?plot.default's labels: a name without backticks, and a deparse of more than one
    #  line joined by spaces, at a width cutoff of 500)
    if isinstance(e, Sym):
        return e.name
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

_TITLE_STYLE = ("col.main", "col.sub", "col.lab", "font.main", "cex.main")


def _log_axes(args, fn):
    if _arg(args, "log") is NULL:
        raise NotSupported(fn + "(log = NULL)")
    log = _string1(_arg(args, "log"), fn + "(log =)") or ""
    if log not in ("", "x", "y", "xy", "yx"):
        raise NotSupported("%s(log =) other than x, y or xy" % fn)
    return log


def _logged(values, axis, log, sess=None):
    if axis not in log:
        return values
    if sess is not None:
        n = sum(1 for v in values if v is not None and v <= 0)
        if n:
            sess.warn("%d %s value%s <= 0 omitted from logarithmic plot" % (n, axis, "" if n == 1 else "s"),
                      _call(_XY_COORDS["plot"][0]))
    return [math.log10(v) if v is not None and v > 0 and math.isfinite(v) else None for v in values]


def _plot_window(sess, args, xs, ys, log, fn):
    usr = ()
    for axis, values in (("x", xs), ("y", ys)):
        limits = _lim(_arg(args, axis + "lim"), "%s(%slim =)" % (fn, axis), axis)
        if axis in log and limits is not None:
            if min(limits) < 0:
                raise _error("Logarithmic axis must have positive limits", "plot.window(...)",
                             ["plot", "plot.default", "localWindow", "plot.window"])
            if min(limits) == 0:
                raise NotSupported("%s() with zero logarithmic limits" % fn)
            limits = _logged(limits, axis, log)
        if axis in log and limits is None and not any(v is not None for v in values):
            sess.warn("no non-missing arguments to min; returning Inf", _call("min(x)"))
            sess.warn("no non-missing arguments to max; returning -Inf", _call("max(x)"))
            raise _error("need finite '%slim' values" % axis, "plot.window(...)",
                         ["plot", "plot.default", "localWindow", "plot.window"])
        bounds = _window(limits, values, axis)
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
        step = max(1, (b - a) // 5)
        multiples = (1, 2, 5) if b - a < 3 else (1, 5) if b - a == 3 else (1,)
        values = [m * 10.0 ** k for k in range(a - 1, b + 1) for m in multiples
                  if (k - a) % step == 0 and (min(lo, a) if value else lo) <= k + math.log10(m) <= hi]
    return [math.log10(v) for v in values], values


def _plot_sig():
    from .base import PLOT_DEFAULT
    return PLOT_DEFAULT


def _plot_args(sess, call, args, method, sig):
    """args, matched by R's generic plot(x, y, ...), matched again to the method's formals, as the method R
    dispatches to matches them: its errors under plot.default's call (R 4.5.3, plot(1:3, pan = 1) is "Error in
    plot.default(1:3, pan = 1) : argument 2 matches multiple formal arguments", Calls: plot)."""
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
    if method == "plot.formula":
        out = [(name, force_arg(sess, v) if name == "data" else v) for name, v in out]
        # (every argument but ylab, plot.formula's own, is evaluated with the data's columns first; ylab last,
        # R 4.5.3: plot(y ~ x, d, ylim = range(y)) is d$y's range)
        out.sort(key=lambda a: a[0] == "ylab")
        return _box_dots(sess, out, {name for name, _ in out} - {"ylab", None})
    return [(name, force_arg(sess, v)) for name, v in out]


def plot(sess, call, args):
    """Dispatch on x before forcing the other arguments of plot(x, y, ...)."""
    from .formula import is_formula
    x = _arg(args, "x")
    if is_formula(x):
        sig = Closure("x", "data", DOTS, "subset", "ylab", "ask")
        return _plot_formula(sess, call, _plot_args(sess, call, args, "plot.formula", sig))
    if has_class(x, "factor"):
        sig = Closure("x", "y", "legend.text", DOTS)
        return _plot_factor(sess, call, _plot_args(sess, call, args, "plot.factor", sig))
    if has_class(x, "table"):
        sig = Closure("x", "type", "ylim", "lwd", "xlab", "ylab", "frame.plot", DOTS)
        return _plot_table(sess, call, _plot_args(sess, call, args, "plot.table", sig))
    cls = getattr(x, "attrs", None) and x.attrs.get("class")
    if cls is not None and not set(cls.data) <= {"Date", "difftime", "AsIs", "data.frame"}:
        raise NotSupported('plot() of an object of class "%s"' % cls.data[0])
    return _plot_default(sess, call, _plot_args(sess, call, args, "plot.default", _plot_sig()))


def _plot_default(sess, call, args):
    frames = ["plot", "plot.default", "plot.xy"]
    from .values import RClosure, RBuiltin
    x = _arg(args, "x")
    if isinstance(x, (RClosure, RBuiltin)):
        return _plot_function(sess, call, args, x)
    own = ("x", "y", "type", "xlim", "ylim", "main", "sub", "xlab", "ylab", "log")
    _check_dots(args, own + _TITLE_STYLE, "plot")
    log = _log_axes(args, "plot")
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
        if (xlab is None and xl is None) or (ylab is None and yl is None):
            raise NotSupported("plot() of a matrix with an NA column name")
        xlab = xl if xlab is None else xlab
        ylab = yl if ylab is None else ylab
    if xlab is None:
        xlab = _label(call, "x", sig) if has_y else "Index"
    if ylab is None:
        ylab = _label(call, "y" if has_y else "x", sig)
    xs, ys = _logged(xs, "x", log, sess), _logged(ys, "y", log, sess)
    pairs = list(zip(xs, ys))
    try:
        usr = _plot_window(sess, args, xs, ys, log, "plot")
    except RError:
        # (plot.window's error comes after plot.new: the device open and a new page started, blank, R 4.5.3)
        page = Page((0.0, 1.0, 0.0, 1.0), "", "", None)
        page.bare = True
        _new_page(sess, page)
        raise
    page = Page(usr, xlab, ylab, _string1(_arg(args, "main"), "plot(main =)"))
    page.log = log
    # (R starts the new page before plot.xy checks the type and style (R 4.5.3, a black box: an error there leaves
    #  the new page current, bare, so a later points() draws on it): an R error from those checks does the same)
    try:
        t = _type(args, "p", "plot", "plot.xy(xy, type, ...)", frames)
        style = _style(args, "plot", "plot.xy(xy, type, ...)", frames)
    except RError:
        page.bare = True
        _new_page(sess, page)
        raise
    _plot_titles(page, args, "plot")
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
    if page is None:
        raise _error("plot.new has not been called yet", "plot.xy(xy.coords(x, y), type = type, ...)", frames)
    if t != "n":
        pairs = zip(_logged(xs, "x", page.log), _logged(ys, "y", page.log))
        _add(sess, page, ("xy", list(pairs), t, style))
    sess.visible = False
    return NULL


def points(sess, call, args):
    """points(x, y, ...): points on the current plot."""
    return _low_level(sess, call, args, "points", "p")


def lines(sess, call, args):
    """lines(x, y, ...): a line through the points, on the current plot."""
    return _low_level(sess, call, args, "lines", "l")


def abline(sess, call, args, dashed=False):
    """abline(a, b, h, v, reg, coef, ...): straight lines on the current plot; a may be a fitted lm (its intercept
    and slope)."""
    frames = ["abline", "int_abline"]
    where = "int_abline(a = a, b = b, h = h, v = v, untf = untf, ...)"
    _check_dots(args, ("a", "b", "h", "v", "reg", "coef"), "abline")
    for n in ("reg", "coef", "untf"):
        if _arg(args, n) is not MISSING:
            raise NotSupported("abline(%s =)" % n)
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
        if line[0] in ("h", "v"):
            axis = "y" if line[0] == "h" else "x"
            pos = _logged([line[1]], axis, page.log)[0]
            if pos is None:
                continue
            line = line[0], pos
        _add(sess, page, ("line", line, style))
    sess.visible = False
    return NULL


_LINE_TYPES = ("blank", "solid", "dashed", "dotted", "dotdash", "longdash", "twodash")
_DASHES = ((), (), (4, 4), (1, 3), (1, 3, 4, 3), (7, 3), (2, 2, 6, 2))
_FILL_PCH = {21: "o", 22: "s", 23: "D", 24: "^", 25: "v"}
_MAT_PCH = "1234567890abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"


def _element(v, i, what):
    if v is MISSING or v is NULL:
        return MISSING
    if not isinstance(v, RVector) or not v.data:
        raise NotSupported(what + " without a nonempty vector")
    return RVector(v.type, [v.data[i % len(v.data)]])


def _series_colour(v, i, fn):
    c = _element(v, i, fn + "(col =)")
    if c is not MISSING and c.data[0] in (None, "transparent"):
        return _BACKGROUND
    return _colour(c, fn, fn + "(...)", [fn])


def _line_type(v, i, fn):
    e = _element(v, i, fn + "(lty =)")
    if e is MISSING:
        return 1
    k = e.data[0]
    if k in _LINE_TYPES:
        return _LINE_TYPES.index(k)
    if k is None:
        return 0
    if k in range(len(_LINE_TYPES)):
        return int(k)
    raise NotSupported(fn + "(lty =) with a custom line pattern")


def _series_style(args, i, fn, cex):
    """One column or legend key. Each aesthetic cycles over its own vector."""
    mat = fn != "legend"
    col = _arg(args, "col", _iv(1 + i % 6) if mat else MISSING)
    lty = _arg(args, "lty", _iv(1 + i % 5) if mat else MISSING)
    pch = _arg(args, "pch", _cv(_MAT_PCH) if mat else MISSING)
    if isinstance(pch, RVector) and pch.type == "character" and pch.data and len(pch.data[0] or "") > 1:
        # (a first string of several characters gives them all, one each, and the other strings are not used)
        pch = RVector("character", list(pch.data[0]))
    symbol = _element(pch, i, fn + "(pch =)")
    marker, bg = None, None
    if symbol is not MISSING and symbol.data[0] is not None:
        if symbol.type == "character":
            marker = symbol.data[0][:1] or None
        elif symbol.data[0] in _FILL_PCH:
            marker = int(symbol.data[0])
            bg = _series_colour(_arg(args, "bg" if mat else "pt.bg"), i, fn)
        else:
            marker = _pch(symbol, fn)
    width = _number1(_element(_arg(args, "lwd"), i, fn), fn + "(lwd =)", 1)
    size = _number1(_element(_arg(args, "cex" if mat else "pt.cex"), i, fn), fn + "(cex =)", cex)
    if not (math.isfinite(width) and width >= 0 and math.isfinite(size) and size >= 0):
        raise NotSupported(fn + "() with this line width or point size")
    return {"col": _series_colour(col, i, fn), "lty": _line_type(lty, i, fn), "lwd": width,
            "pch": marker, "cex": size, "bg": bg}


def _matplot(sess, call, args, fn):
    from . import mem
    _only(args, ("x", "y", "type", "col", "lty", "lwd", "pch", "cex", "bg", "xlim", "ylim", "log", "add",
                 "xlab", "ylab", "main", "sub") + _TITLE_STYLE, fn)
    if fn != "matplot" and _arg(args, "add") is not MISSING:
        # (R's error: matplot(add = TRUE) is what they call, so theirs is a second one)
        raise NotSupported("%s(add =)" % fn)
    x, y = _arg(args, "x"), _arg(args, "y")
    source = "y"
    if y is MISSING:
        x, y, source = MISSING, x, "x"
    n, ny = _matrix_size(y, fn)
    m, nx = (n, 1) if x is MISSING else _matrix_size(x, fn)
    if m != n:
        msg = "'x' and 'y' must have same number of rows"
        if fn != "matplot":
            raise _error(msg, "matplot(x = x, y = y, type = type, lty = lty, lwd = lwd, pch = pch, col = col)",
                         [fn, "matplot"])
        raise RError(msg, call)
    if not n or not nx or not ny:
        raise NotSupported(fn + "() of an empty matrix")
    add = fn != "matplot" or _flag(_arg(args, "add", _lv(False)), "if (!add) {\n    NULL\n}", [fn], "matplot(add =)")
    if add and _page(sess) is None:
        _open(sess)
        frames = ([] if fn == "matplot" else [fn]) + ["matplot", "lines", "lines.default", "plot.xy"]
        raise _error("plot.new has not been called yet", "plot.xy(xy.coords(x, y), type = type, ...)", frames)
    count = max(nx, ny)
    with mem.reserve(n * (nx + ny), "double", (4 * n * count, "double")):
        xs = list(range(1, n + 1)) if x is MISSING else _numbers(x, fn)
        ys = _numbers(y, fn)
        page = _page(sess)
        log = page.log if add else _log_axes(args, fn)
        if log and any(v is not None and v <= 0 for axis, vs in (("x", xs), ("y", ys)) if axis in log for v in vs):
            raise NotSupported(fn + "() with nonpositive logarithmic coordinates")
        xs, ys = _logged(xs, "x", log), _logged(ys, "y", log)
        if not add:
            usr = _under([fn], ["plot"], lambda: _plot_window(sess, args, xs, ys, log, fn))
            xl = _string1(_arg(args, "xlab"), "matplot(xlab =)")
            yl = _string1(_arg(args, "ylab"), "matplot(ylab =)")
            if xl is None:
                xl = "" if x is MISSING else _label(call, "x", _formals(fn))
            if yl is None:
                yl = _label(call, source, _formals(fn))
            page = Page(usr, xl, yl, _string1(_arg(args, "main"), "matplot(main =)"))
            page.log = log
            _plot_titles(page, args, fn)
            _new_page(sess, page)
        default = "l" if fn == "matlines" else "p"
        types = _arg(args, "type")
        if isinstance(types, RVector) and types.type == "character" and len(types.data) == 1 and len(types.data[0] or "") > 1:
            # (one string of several letters gives the columns' types in turn, R 4.5.3: type = "lp")
            types = RVector("character", list(types.data[0]))
        lty = _arg(args, "lty")
        if isinstance(lty, RVector) and None in lty.data:
            raise NotSupported(fn + "(lty =) with NA")
        outer = [] if fn == "matplot" else [fn]
        for i in range(count):
            typ = _element(types, i, fn + "(type =)")
            if i or add:
                t = _type([("type", typ)], default, fn, "plot.xy(xy.coords(x, y), type = type, ...)",
                          outer + ["matplot", "lines", "lines.default", "plot.xy"])
            else:
                t = _type([("type", typ)], default, fn, "plot.xy(xy, type, ...)",
                          outer + ["matplot", "plot", "plot.default", "plot.xy"])
            if t != "n":
                a, b = n * (i % nx), n * (i % ny)
                pairs = list(zip(xs[a:a + n], ys[b:b + n]))
                style = _series_style(args, i, fn, 1)
                _add(sess, page, ("xy", pairs, t, style))
    sess.visible = False
    return NULL


def matplot(sess, call, args):
    return _matplot(sess, call, args, "matplot")


def matlines(sess, call, args):
    return _matplot(sess, call, args, "matlines")


def matpoints(sess, call, args):
    return _matplot(sess, call, args, "matpoints")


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
        panels.append((_panel(page), page.panel or (c / nc, r / nr, 1.0 / nc, 1.0 / nr)))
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
        if isinstance(item[-1], dict) and item[-1].get("col") == _BACKGROUND:
            # (in the background colour: invisible, so the page is the one without it, as R's)
            continue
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
        xt, xv = _axis_values(x0, x1, "x" in page.log)
        yt, yv = _axis_values(y0, y1, "y" in page.log)
        opts = dict(xlabel=page.xlab, ylabel=page.ylab, xmin=x0, xmax=x1, ymin=y0, ymax=y1, frame=page.frame,
                    legend=False, xticks=xt, xticklabels=_tick_labels(xv), yticks=yt, yticklabels=_tick_labels(yv),
                    margins=0)
    if page.xaxis is not None:
        opts["xticks"], opts["xticklabels"] = page.xaxis
    if page.yaxis is not None:
        opts["yticks"], opts["yticklabels"] = page.yaxis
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
    lty = style.get("lty", 1)
    dash = ",".join("%g" % (d * width) for d in _DASHES[lty])
    if t == "b" and lty:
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
            out.extend(G.Text(style["pch"], x, y, color=color, fontsize=_TEXT_PX * style["cex"], no_bbox=True)
                       for x, y in kept)
            return out
        ink = color or "currentColor"
        if style["pch"] in _FILL_PCH:
            marker, face = _FILL_PCH[style["pch"]], style["bg"] or "none"
        else:
            marker, filled = _PCH[style["pch"]]
            face = ink if filled else "none"
        opts = {}
        if style["pch"] in (3, 4) or style["lwd"] != 1 and style["pch"] not in (15, 16, 17, 18):
            # (lwd is a symbol's outline width too, but the solid symbols 15 to 18 have no outline, R 4.5.3)
            opts.update(marker_edge_width=width, marker_edge=ink)
        out.append(G.Points([p[0] for p in kept], [p[1] for p in kept], marker=marker, size=3.5 * style["cex"],
                            color=face, edgecolor=ink, **opts))
    return out


def _line_prim(G, line, style, usr):
    color, width = style["col"], (style["lwd"] if style["lwd"] > 0 else 0.5)
    if line[0] == "h":
        return G.AxLine(line[1], False, color=color, thickness=width)
    if line[0] == "v":
        return G.AxLine(line[1], True, color=color, thickness=width)
    _, a, b = line
    x0, x1 = usr[0], usr[1]
    return G.Line([x0, x1], [a + b * x0, a + b * x1], color=color, thickness=width, dash=style.get("dash"))


def _plot_function(sess, call, args, f):
    """plot(f, from, to): plot.function's curve of f (its y argument is `from`); ylab f's expression for a named
    function, none for one written in place (R 4.5.3, read from its PostScript output)."""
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
    respect = _arg(args, "respect", _lv(False))
    if (not nr or not nc or not isinstance(respect, RVector) or len(respect.data) != 1
            or _flag(respect, "if (respect) NULL", ["layout"])):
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


def _geometry(sess, name):
    nr, nc, bycol = _layout(sess)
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
        l, r = (e * (1 / 7) / w for e in (l, r))
        b, t = (e * (1 / 7) / h for e in (b, t))
        plt = (l, 1 - r, b, 1 - t)
        return _dv(*plt) if name == "plt" else _dv((plt[1] - plt[0]) * w / (1 / 7), (plt[3] - plt[2]) * h / (1 / 7))
    if name == "plt":
        return _dv(_ratio(l, fw), 1 - _ratio(r, fw), _ratio(b, fh), 1 - _ratio(t, fh))
    return _dv(fw - l - r, fh - b - t)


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
    kept, the other converted through the device's units, as R's are (72 to the inch, a line mex * cex * 14.4 of
    them): past a double's range Inf, and Inf over Inf NaN (R 4.5.3: par(mai = rep(1e308, 4)); par(mex = 1e308) gives
    a NaN mar; par(mai = rep(1, 4)); par(mex = 1e308) a 0 mar)."""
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


# (the device's units: 72 to the inch, and a line of text at cex 1 and mex 1 14.4 of them, par("csi") 0.2 inches)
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
    side, line = {"main": (3, 1.5), "sub": (1, 4), "xlab": (1, 3), "ylab": (2, 3)}[name]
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


# Default PDF device, printable ASCII. Widths and pair adjustments (thousandths of an em) measured
# with R 4.5.3 strwidth(s, units = "inches") for characters and pairs at 12 points.
_WIDTHS = (
    278, 278, 355, 556, 556, 889, 667, 222, 333, 333, 389, 584, 278, 584, 278, 278,
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
    1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
    222, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
    556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
)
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


def _text_width(s, scale):
    """The width of s in Helvetica, as a fraction of the 7-inch page, the unit R measures it in."""
    width = 0
    for i, ch in enumerate(s):
        if not 32 <= ord(ch) <= 126:
            raise NotSupported("legend() with non-ASCII or multiline labels")
        width += _WIDTHS[ord(ch) - 32]
        if i:
            width += _KERN.get(s[i - 1:i + 1], 0)
    return 0.001 * width * math.floor(12 * scale + 0.5) / 504


_POSITIONS = ("bottomright", "bottom", "bottomleft", "left", "topleft", "top", "topright", "right", "center")


def _legend_number(args, name, default):
    v = _number1(_arg(args, name), "legend(%s =)" % name, default)
    if not math.isfinite(v):
        raise NotSupported("legend(%s =) with a nonfinite value" % name)
    return v


def _legend_position(page, args, x, y, w, h):
    if x.type == "character":
        key = _string1(x, "legend(x =)")
        matches = [key] if key in _POSITIONS else [p for p in _POSITIONS if p.startswith(key)]
        if len(matches) != 1:
            choices = ", ".join('“%s”' % p for p in _POSITIONS)
            where = 'match.arg(x, c("' + '", "'.join(_POSITIONS) + '"))'
            raise _error("'arg' should be one of " + choices, where, ["legend", "match.arg"])
        key = matches[0]
        inset = _numbers(_arg(args, "inset", _dv(0)), "legend(inset =)")
        if len(inset) not in (1, 2) or any(i is None or not math.isfinite(i) for i in inset):
            raise NotSupported("legend(inset =) other than one or two numbers")
        a, b, c, d = page.usr
        dx, dy = (b - a) * inset[0], (d - c) * inset[-1]
        left = a + dx if "left" in key else b - w - dx if "right" in key else (a + b - w) / 2
        top = d - dy if "top" in key else c + h + dy if "bottom" in key else (c + d + h) / 2
    else:
        if len(x.data) not in (1, 2) or (isinstance(y, RVector) and len(y.data) != len(x.data)):
            raise NotSupported("legend() without one or two coordinate pairs")
        xs = _numbers(x, "legend(x =)")
        if y in (NULL, MISSING):
            xs, ys = list(range(1, len(xs) + 1)), xs
        else:
            ys = _numbers(y, "legend(y =)")
        xs, ys = _logged(xs, "x", page.log), _logged(ys, "y", page.log)
        if any(v is None or not math.isfinite(v) for v in xs + ys):
            raise NotSupported("legend() without one or two finite coordinate pairs")
        if len(xs) == 2:
            return min(xs), max(ys), abs(xs[1] - xs[0]), abs(ys[1] - ys[0])
        left = xs[0] - _legend_number(args, "xjust", 0) * w
        top = ys[0] + (1 - _legend_number(args, "yjust", 1)) * h
    return left, top, w, h


def legend(sess, call, args):
    """The invisible geometry is also the geometry used to draw the keys, box and labels."""
    from . import mem
    _only(args, ("x", "y", "legend", "fill", "col", "border", "lty", "lwd", "pch", "bty", "bg", "box.col",
                 "cex", "pt.cex", "pt.bg", "xjust", "yjust", "x.intersp", "y.intersp", "text.width", "text.col",
                 "merge", "plot", "ncol", "horiz", "title", "inset", "title.col", "seg.len"), "legend")
    x, y, labels = _arg(args, "x"), _arg(args, "y"), _arg(args, "legend")
    if labels is MISSING:
        labels, y = y, MISSING
    if not isinstance(x, RVector) or not isinstance(labels, RVector):
        raise NotSupported("legend() without position and labels")
    n = len(labels.data)
    if not n:
        raise RError("'legend' is of length 0", call)
    p = _open(sess)
    page = _page(sess)
    if page is None:
        # The error names the first line of an anonymous text measurement call.
        from .values import RClosure
        definition = _call('function(s, units = "user", cex = NULL, font = NULL, vfont = NULL, ...) NULL')
        e = RError("plot.new has not been called yet", Lang(RClosure(definition, None, None), []))
        e.frames = ["legend", "mapply", "<Anonymous>"]
        raise e
    with mem.reserve(n, "character", (12 * n, "double")):
        words = _strings(labels, "legend(legend =)", na=None)
        return _legend_keys(sess, call, page, args, x, y, words, p["cex"].data[0])


def _legend_keys(sess, call, page, args, x, y, words, base):
    n = len(words)
    nc = int(_legend_number(args, "ncol", 1))
    if _flag(_arg(args, "horiz", _lv(False)), "if (horiz) {\n    NULL\n}", ["legend"], "legend(horiz =)"):
        if nc != 1:
            sess.warn("horizontal specification overrides: Number of columns := %d" % n, call)
        nc = n
    if not 1 <= nc <= n:
        raise NotSupported("legend() with this column count")
    nr = (n + nc - 1) // nc
    title = _string1(_arg(args, "title"), "legend(title =)")
    cex = _legend_number(args, "cex", 1)
    scale = cex * base
    pin = _geometry(sess, "pin").data
    if min(pin) <= 0 or scale <= 0 or not math.isfinite(12 * scale):
        raise NotSupported("legend() without positive text size and plot region")
    a, b, c, d = page.usr
    # (the sums below are in R's order, and pin and the character size as R has them, so that a legend's size and
    # text positions round and print as R's: 648 legends recorded, R 4.5.3)
    dx, dy = 0.15 * scale / (pin[0] / (b - a)), scale * (0.19999999999999996 * (d - c) / pin[1])

    def across(s):
        # (an NA label takes no room and isn't drawn, R 4.5.3)
        return 0.0 if s is None else _text_width(s, scale) / (pin[0] * (1 / 7) / (b - a))

    fill = _arg(args, "fill")
    for name in ("fill", "col"):
        if _arg(args, name) is NULL:
            # (R 4.5.3: fill = NULL still takes a box's room; col = NULL is an error where keys are drawn)
            raise NotSupported("legend(%s = NULL)" % name)
    filled = fill not in (MISSING, NULL)
    lty = _arg(args, "lty")
    lines = _arg(args, "lwd") not in (MISSING, NULL)
    if lty not in (MISSING, NULL):
        if not isinstance(lty, RVector):
            raise NotSupported("legend(lty =) without a vector")
        if None in lty.data and not any(_line_type(lty, i, "legend") for i, k in enumerate(lty.data) if k is not None):
            raise _error("missing value where TRUE/FALSE needed", "if (do.lines) {\n    NULL\n}", ["legend"])
        lines = lty.type == "character" or any(_line_type(lty, i, "legend") for i in range(len(lty.data)))
    points = _arg(args, "pch") not in (MISSING, NULL)
    unmerged = "'merge = TRUE' has no effect when no line segments are drawn"
    merge = _flag(_arg(args, "merge", _lv(lines and points)),
                  "if (merge) -0.7 else 0" if lines else 'if (merge) warning("%s")' % unmerged, ["legend"],
                  "legend(merge =)")
    if merge and not lines:
        sess.warn(unmerged, call)
        merge = False
    seg = _legend_number(args, "seg.len", 2) if lines else 0
    gap = _legend_number(args, "x.intersp", 1)
    step = dy * (_legend_number(args, "y.intersp", 1) - 1) + dy
    keys = ([0.8 * dx] if filled else []) + ([(seg - (0.7 if merge else 0)) * dx] if lines else [])
    width = _legend_number(args, "text.width", max(across(s) for s in words))
    if width < 0:
        raise RError("'text.width' must be numeric, >= 0, or a scalar NA", call)
    stride = width + (gap + 1) * dx
    for part in keys:
        stride += part
    title_width = across(title) if title else 0
    extra = max(0, title_width - nc * stride)
    w = (title_width if extra else nc * stride) + dx / 2
    head = step if title is not None else 0
    h = nr * step + dy + head
    left, top, w, h = _legend_position(page, args, x, y, w, h)
    if x.type != "character" and len(x.data) == 2:
        # (between two corners the columns share the box's width, R 4.5.3)
        if nc > 2:
            raise NotSupported("legend() between two corners with more than two columns")
        extra, stride = 0, w / nc
    xs = []
    for i in range(n):
        tx = left + dx + extra / 2 + (i // nr) * stride
        for part in keys + [gap * dx]:
            tx += part
        xs.append(tx)
    ys = [top - (dy / 2 + head) - (i % nr + 0.5) * step for i in range(n)]
    pch = _arg(args, "pch")
    if points and isinstance(pch, RVector) and pch.type == "character" and len(pch.data) > 1 and len(pch.data[0] or "") > 1:
        sess.warn("not using pch[2..] since pch[1L] has multiple chars", call)
    plot = _arg(args, "plot", _lv(True))
    if isinstance(plot, RVector) and len(plot.data) != 1:
        if plot.data:
            raise _error("'length = %d' in coercion to 'logical(1)'" % len(plot.data), 'plot && bty != "n"', ["legend"])
        plot = _lv(None)
    bty = _arg(args, "bty")
    plain = isinstance(bty, RVector) and bty.data == ["n"]
    if _flag(plot, _IF_PLOT if plain else 'if (plot && bty != "n") {\n    NULL\n}', ["legend"], "legend(plot =)"):
        bty = _string1(_arg(args, "bty", _cv("o")), "legend(bty =)")
        if bty == "o":
            bg = _series_colour(_arg(args, "bg"), 0, "legend")
            border = _series_colour(_arg(args, "box.col"), 0, "legend")
            _add(sess, page, ("rect", [(left, top - h, left + w, top)], bg, border))
        elif bty != "n":
            raise NotSupported("legend(bty =) other than o or n")
        if title:
            col = _series_colour(_arg(args, "title.col", _arg(args, "text.col")), 0, "legend")
            _add(sess, page, ("text", [(left + w / 2, top - (dy + step) / 2, title)], 0.5, scale, col))
        for i, (tx, ty, word) in enumerate(zip(xs, ys, words)):
            style = _series_style(args, i, "legend", cex)
            style["cex"] *= base
            end = tx - gap * dx
            if filled:
                start = tx - sum(keys) - gap * dx
                box = [(start, ty - 0.25 * dy, start + 0.8 * dx, ty + 0.25 * dy)]
                border = _series_colour(_arg(args, "border"), i, "legend")
                if _element(fill, i, "legend(fill =)").data[0] is not None:
                    _add(sess, page, ("rect", box, _series_colour(fill, i, "legend"), border))
            if lines:
                _add(sess, page, ("xy", [(end - seg * dx, ty), (end, ty)], "l", style))
            if points:
                px = end - seg * dx / 2 if merge else end
                _add(sess, page, ("xy", [(px, ty)], "p", style))
            col = _series_colour(_arg(args, "text.col"), i, "legend")
            if word is not None:
                _add(sess, page, ("text", [(tx, ty, word)], 0, scale, col))
    rect = _named_list([("w", _dv(w)), ("h", _dv(h)), ("left", _dv(left)), ("top", _dv(top))])
    text = _named_list([("x", _dbl(xs)), ("y", _dbl(ys))])
    sess.visible = False
    return _named_list([("rect", rect), ("text", text)])


def title(sess, call, args):
    """title(main, sub, xlab, ylab): draw in the margins over the plot's own labels."""
    _only(args, ("main", "sub", "xlab", "ylab") + _TITLE_STYLE, "title")
    page = _current(sess, call)
    for name in ("main", "sub", "xlab", "ylab"):
        label = _string1(_arg(args, name), "title(%s =)" % name)
        if label is not None:
            _add(sess, page, _title_item(args, "title", name, label))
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
    if axis_name in page.log:
        ticks = _logged(ticks, axis_name, page.log)
        if None in ticks:
            raise NotSupported("axis() with nonpositive logarithmic ticks")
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
        if page.log:
            raise NotSupported("curve(add =) on logarithmic axes")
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
            # (seq.int(from, to, length.out = n)'s points: from + i * by, by = (to - from) / (n - 1), the last one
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
        _, pts, adj, cex, col = item[:5]
        vadj = item[5] if len(item) > 5 else 0.5
        align = "left" if adj <= 0.25 else "right" if adj >= 0.75 else "center"
        if vadj != 0.5:
            return [_AdjText(s, x, y, vadj, color=col, fontsize=_TEXT_PX * cex, horizontal_alignment=align,
                             no_bbox=True) for x, y, s in pts if x is not None and y is not None]
        return [G.Text(s, x, y, color=col, fontsize=_TEXT_PX * cex, horizontal_alignment=align, no_bbox=True)
                for x, y, s in pts if x is not None and y is not None]
    if kind == "mtext":
        _, words, side, line, adj, col = item[:6]
        size, font = item[6:] if len(item) > 6 else (1, 1)
        align = "left" if adj <= 0.25 else "right" if adj >= 0.75 else "center"
        return [_MarginText(s, side, line, lh, adj=adj, color=col, fontsize=_TEXT_PX * size, font=font,
                            horizontal_alignment=align)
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



# ------------------------------------------------------------------ hist(), barplot(), boxplot()
#
# What R 4.5.3 does, observed as a black box and read in ?hist, ?barplot, ?boxplot, ?boxplot.stats and ?fivenum:
#
# - hist(x) counts x in pretty(range(x), nclass.Sturges(x), min.n = 1)'s cells, each (a, b] and the first [a, b];
#   its value, a list of class "histogram" (breaks, counts (integer), density, mids, xname, equidist), is
#   invisible when it plots and visible with plot = FALSE.  A number of breaks is pretty()'s n; a vector, the
#   breaks themselves.
# - barplot(height) draws one bar per element (a matrix: one stacked bar per column, or with beside = TRUE one group
#   of bars per column) and returns the bars' midpoints, invisibly: a one-column matrix for a vector, a vector for
#   stacked bars, a matrix like height's for beside.  Bar i starts space * mean(width) after the last one ended;
#   space is 0.2, or c(0, 1) (within a group, before it) with beside.
# - boxplot(...) of vectors, a list, a data frame or y ~ g returns boxplot.stats()'s values for each group: stats
#   (fivenum's Tukey hinges, the whiskers pulled in to the most extreme values within range * IQR of the hinges),
#   n, conf (median +- 1.58 IQR / sqrt(n)), out and group (the values beyond, and their groups) and names, invisibly.
#
# The drawing is a plain one (bars and boxes as rectangles on a page): Rscript prints nothing for any of them.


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
    """The call R names in an error or warning of the method a generic dispatched to: the call as written, under
    the method's name (R 4.5.3: hist(1:4, breaks = Inf) is "Error in hist.default(1:4, breaks = Inf)")."""
    return Lang(sym(name), call.args)


def _flag(v, if_text, frames, call_text=None):
    """A TRUE/FALSE argument R reads with if (): its value; NA and length zero are R's errors in that if (R 4.5.3,
    hist(1:3, plot = NA) is "Error in if (plot) { : missing value where TRUE/FALSE needed")."""
    if isinstance(v, RVector) and v.type in ("logical", "integer", "double") and not (v.attrs and "class" in v.attrs):
        if not v.data:
            raise _error("argument is of length zero", if_text, frames)
        if len(v.data) > 1:
            raise _error("the condition has length > 1", if_text, frames)
        e = v.data[0]
        if e is None or e != e:
            raise _error("missing value where TRUE/FALSE needed", if_text, frames)
        return bool(e)
    raise NotSupported("%s of this kind of value" % (call_text or "this argument"))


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
    """gray.colors(n) (?gray.colors: levels 0.3 to 0.9, evenly spaced after a gamma of 2.2), a matrix's bars."""
    lo, hi = 0.3 ** 2.2, 0.9 ** 2.2
    levels = [(lo + (hi - lo) * (i / (n - 1) if n > 1 else 0.0)) ** (1 / 2.2) for i in range(n)]
    return ["#%02x%02x%02x" % ((int(255 * v + 0.5),) * 3) for v in levels]


# (hist.default's arguments that only the drawing uses, in its formals' order)
_HIST_DRAWN = ("freq", "col", "border", "main", "xlim", "ylim", "xlab", "ylab")


# (the first line of the if R names: the rest of each statement is never shown, so a stand-in body)
_IF_PLOT = "if (plot) {\n    NULL\n}"


def _hist_breaks(sess, call, xs, breaks):
    finite = [v for v in xs if v is not None and math.isfinite(v)]
    if breaks is MISSING or (isinstance(breaks, RVector) and breaks.type == "character" and breaks.data == ["Sturges"]):
        n = math.ceil(math.log2(len(finite)) + 1) if finite else 1
        k = n
    elif isinstance(breaks, RVector) and breaks.type in ("integer", "double") and len(breaks.data) == 1:
        k = breaks.data[0]
        if k is None or k != k or not 1 <= k < math.inf:
            e = RError("invalid number of 'breaks'", _method_call("hist.default", call))
            e.frames = ["hist", "hist.default"]
            raise e
        if k > 1e6:
            # (R 4.5.3: hist(0:1, breaks = 2e6) warns "'breaks = 2e+06' is too large and set to 1e6")
            sess.warn("'breaks = %g' is too large and set to 1e6" % k, _method_call("hist.default", call))
            k = 1e6
        k = int(k)
    elif isinstance(breaks, RVector) and breaks.type in ("integer", "double") and len(breaks.data) > 1:
        b = breaks.data
        if any(e is None for e in b) or any(b[i] >= b[i + 1] for i in range(len(b) - 1)):
            raise NotSupported("hist(breaks =) not increasing")
        nm = breaks.attrs.get("names") if breaks.attrs else None
        return RVector(breaks.type, b, {"names": nm} if nm is not None else None)
    else:
        raise NotSupported("hist(breaks =) of this kind of value")
    if not finite:
        raise NotSupported("hist() of no finite values")
    from .pretty import pretty_vector
    return pretty_vector(sess, min(finite), max(finite), k, 1)


def hist(sess, call, args):
    """hist(x, breaks, freq, plot, ...): a histogram's counts in pretty cells, drawn as bars."""
    _only(args, ("x", "breaks", "freq", "plot", "main", "xlab", "ylab", "col", "border", "xlim", "ylim"), "hist")
    x = _arg(args, "x")
    if isinstance(x, RVector) and x.type not in ("integer", "double"):
        raise NotSupported("hist() of this kind of value")
    if isinstance(x, RVector) and x.attrs and "class" in x.attrs:
        # (a date's histogram is hist.Date's)
        raise NotSupported("hist() of an object of class \"%s\"" % x.attrs["class"].data[0])
    xs = _plain_numbers(x, "hist()")
    break_vector = _hist_breaks(sess, call, xs, _arg(args, "breaks"))
    breaks = break_vector.data
    finite = [v for v in xs if v is not None and math.isfinite(v)]
    k = len(breaks) - 1
    # (the whole peak reserved first: breaks, counts, density and mids, as pretty() reserves its own)
    with mem.reserve(k + 1, "double", (k, "integer"), (k, "double"), (k, "double")):
        # (R 4.5.3: for one or two cells the fuzz scales with the data range, for three or four with
        # the smallest cell width, otherwise with the median width. An open end can make the median infinite.)
        diffs = sorted(breaks[i + 1] - breaks[i] for i in range(k))
        med = diffs[k // 2] if k % 2 else (diffs[k // 2 - 1] + diffs[k // 2]) / 2
        scale = diffs[0] if k <= 4 else med
        if k <= 2 and finite:
            scale = max(finite) - min(finite)
        fuzz = 1e-7 * scale
        fuzzy = [breaks[0] - fuzz] + [b + fuzz for b in breaks[1:]]
        if any(v < fuzzy[0] or v > fuzzy[-1] for v in finite):
            e = RError("some 'x' not counted; maybe 'breaks' do not span range of 'x'",
                       _method_call("hist.default", call))
            e.frames = ["hist", "hist.default"]
            raise e
        counts = [0] * k
        import bisect
        for v in finite:
            # (cells (a, b], the first [a, b]: the cell whose upper (fuzzy) break is the first >= v)
            i = bisect.bisect_left(fuzzy, v) - 1
            counts[max(i, 0)] += 1
        n = len(finite)
        widths = [breaks[i + 1] - breaks[i] for i in range(k)]
        density = [counts[i] / (n * widths[i]) if n else math.nan for i in range(k)]
        mids = [(breaks[i] + breaks[i + 1]) / 2 for i in range(k)]
    sig = _formals("hist")
    xname = _label(call, "x", sig)
    if "<vector>" in xname:
        # (do.call()'s x is a value, whose deparse R names)
        raise NotSupported("hist() of a value passed by do.call()")
    # (named breaks, as quantile()'s: their names kept, the upper ones on mids, R 4.5.3)
    bn = break_vector.attrs.get("names") if break_vector.attrs else None
    mid_attrs = {"names": RVector("character", list(bn.data[1:]))} if bn is not None else None
    spread = max(widths) - min(widths)
    # (two open ends: Inf - Inf, so NA, R 4.5.3)
    equidist = None if spread != spread else spread < 1e-7 * (sum(widths) / k)
    result = _named_list([("breaks", break_vector), ("counts", RVector("integer", counts)), ("density", _dbl(density)),
                          ("mids", _dbl(mids, mid_attrs)), ("xname", RVector("character", [xname])),
                          ("equidist", RVector("logical", [equidist]))], "histogram")
    plot = _arg(args, "plot")
    if plot is not MISSING and not _flag(plot, _IF_PLOT, ["hist", "hist.default"], "hist(plot =)"):
        unused = [n for n in _HIST_DRAWN if _arg(args, n) is not MISSING]
        if unused:
            sess.warn("argument%s %s %s not made use of" % ("s" if len(unused) > 1 else "", ", ".join(
                "\u2018%s\u2019" % n for n in unused), "are" if len(unused) > 1 else "is"),
                _method_call("hist.default", call))
        return result
    if not all(math.isfinite(b) for b in breaks):
        raise NotSupported("hist() drawn with an infinite break")
    freq = _arg(args, "freq")
    use_freq = equidist if freq in (MISSING, NULL) else _flag(
        freq, "if (freq) x$counts else x$density", ["hist", "hist.default", "plot", "plot.histogram"], "hist(freq =)")
    if use_freq and not equidist:
        # (R draws it and warns that the areas are wrong)
        raise NotSupported("hist(freq = TRUE) with cells of unequal width")
    heights = counts if use_freq else density
    xlab = _string1(_arg(args, "xlab"), "hist(xlab =)")
    ylab = _string1(_arg(args, "ylab"), "hist(ylab =)")
    main = _string1(_arg(args, "main"), "hist(main =)")
    usr = (_window(_lim(_arg(args, "xlim"), "hist(xlim =)", "x"), [breaks[0], breaks[-1]], "x") +
           _window(_lim(_arg(args, "ylim"), "hist(ylim =)", "y"), [0.0, float(max(heights) if heights else 1)], "y"))
    page = _bars_page(sess, args, usr, xname if xlab is None else xlab,
                      ("Frequency" if use_freq else "Density") if ylab is None else ylab,
                      "Histogram of " + xname if _arg(args, "main") is MISSING else main, "hist")
    fills = _fills(args, "hist", call, k)
    border = _border(args, "hist", call)
    for i in range(k):
        page.items.append(("rect", [(breaks[i], 0.0, breaks[i + 1], float(heights[i]))], fills[i], border))
    sess.visible = False
    return result


def _formals(name):
    from .base import FORMALS
    return FORMALS[name]


def _bar_positions(widths, spaces, mean_w):
    """Each bar's left and right edge: bar i starts spaces[i] * mean_w (the mean of the widths as given, before
    they are recycled: R 4.5.3, barplot(1:3, width = c(1, 2))'s midpoints are 0.8 2.6 4.4) after the last ends."""
    out, x = [], 0.0
    for w, s in zip(widths, spaces):
        x += s * mean_w
        out.append((x, x + w))
        x += w
    return out


def _recycle(vals, n, what):
    if not vals:
        raise NotSupported("%s of no values" % what)
    return [vals[i % len(vals)] for i in range(n)]


# (barplot.default's first if: its error for plot = NA, R 4.5.3)
_IF_BARPLOT = ("if (plot && axisnames && is.null(names.arg)) names.arg <- if (is.matrix(height)) colnames(height) "
               "else names(height)")


def _value_window(lim, values):
    """barplot's par("usr") along the value axis: the limits given, else the range of the bars' ends and of each
    end, and of the bar's base moved by -1% of it (the base adjusted as R adjusts it), with no 4% margin (R 4.5.3: barplot(1:3)'s is -0.03 .. 3, barplot(c(-2, 3))'s -2 .. 3)."""
    if lim is not None:
        if lim[0] == lim[1]:
            # As in _window for a constant, without the 4% margin on the value axis.
            d = 0.4 * abs(lim[0]) if lim[0] != 0 else 1.0
            return lim[0] - d, lim[1] + d
        return lim
    ends = [v for v in values if v is not None and v == v]
    if not ends:
        raise NotSupported("barplot() of no finite heights")
    ends = ends + [-0.01 * v for v in ends]
    lo, hi = min(ends), max(ends)
    if lo == hi:
        return -1.0, 1.0
    return lo, hi


def barplot(sess, call, args):
    """barplot(height, width, space, names.arg, beside, horiz, ...): bars, and their midpoints."""
    _only(args, ("height", "width", "space", "names.arg", "beside", "horiz", "col", "border", "main", "xlab", "ylab",
                 "xlim", "ylim", "plot"), "barplot")
    height = _arg(args, "height")
    if not isinstance(height, RVector) or height.type not in ("integer", "double", "logical"):
        raise NotSupported("barplot() of this kind of value")
    dim = height.attrs.get("dim") if height.attrs else None
    if height.attrs and not set(height.attrs) <= {"names", "dim", "dimnames", "class"}:
        raise NotSupported("barplot() of a value with these attributes")
    cls = height.attrs.get("class") if height.attrs else None
    if cls is not None and list(cls.data) != ["table"]:
        raise NotSupported("barplot() of an object of class \"%s\"" % cls.data[0])
    hs = [None if e is None else float(e) for e in height.data]
    beside = _yes(args, "beside", "barplot", False)
    horiz = _yes(args, "horiz", "barplot", False)
    plot = _arg(args, "plot")
    if isinstance(plot, RVector) and len(plot.data) > 1:
        raise _error("'length = %d' in coercion to 'logical(1)'" % len(plot.data), "plot && axisnames",
                     ["barplot", "barplot.default"])
    plot = True if plot is MISSING else _flag(plot, _IF_BARPLOT, ["barplot", "barplot.default"], "barplot(plot =)")
    if dim is not None and len(dim.data) == 1:
        dim = None
    if dim is not None and len(dim.data) != 2:
        raise NotSupported("barplot() of an array")
    if dim is None:
        nr, nc, kind = len(hs), 1, "vector"
    else:
        nr, nc = int(dim.data[0]), int(dim.data[1])
        kind = "beside" if beside else "stacked"
    nbars = nr * nc if kind == "beside" else (nr if kind == "vector" else nc)
    if nbars == 0:
        raise NotSupported("barplot() of no values")
    w = _arg(args, "width")
    given_w = _plain_numbers(w, "barplot(width =)") if w is not MISSING else [1.0]
    sp = _arg(args, "space")
    if sp in (MISSING, NULL):
        sp_vals = [0.0, 1.0] if kind == "beside" else [0.2]
    else:
        sp_vals = _plain_numbers(sp, "barplot(space =)")
    if not given_w or not sp_vals or any(e is None for e in sp_vals + given_w):
        raise NotSupported("barplot() with no or a missing width or space")
    mean_w = sum(given_w) / len(given_w)
    quirk = False
    if kind == "beside":
        if len(sp_vals) == 2:
            # (the widths recycled along a group's bars, the same in every group; c(within, before) a group)
            widths = [given_w[(i % nr) % len(given_w)] for i in range(nbars)]
            spaces = [sp_vals[1] if i % nr == 0 else sp_vals[0] for i in range(nbars)]
        elif len(sp_vals) == 1:
            # (R 4.5.3 with beside and one space: nrow(height) bars only, their midpoints then made a matrix of
            # ncol(height) columns, recycled (barplot(matrix(1:4, 2), beside = TRUE, space = 0) is a 1-by-2
            # matrix 0.5 1.5))
            quirk = True
            widths = [given_w[i % len(given_w)] for i in range(nr)]
            spaces = [sp_vals[0]] * nr
        else:
            raise NotSupported("barplot(beside = TRUE) with space of more than two values")
    else:
        widths = [given_w[i % len(given_w)] for i in range(nbars)]
        if len(sp_vals) > nbars:
            raise NotSupported("barplot(space =) of more values than bars")
        if nbars % len(sp_vals):
            from .parse import parse
            for _ in range(2):
                sess.warn("longer object length is not a multiple of shorter object length", parse("space + width")[0])
        spaces = _recycle(sp_vals, nbars, "barplot(space =)")
    edges = _bar_positions(widths, spaces, mean_w)
    mids = [(a + b) / 2 for a, b in edges]
    # the bars' rectangles, (bar, from, to, colour) along the value axis; the value axis's ends
    rects, ends = [], []
    if kind == "stacked":
        for j in range(nc):
            # (each segment from the running sum to the next, also downward for a negative height; an NA ends the
            # column's sums, as cumsum's, R 4.5.3)
            at = 0.0
            ends.append(0.0)
            for i in range(nr):
                v = hs[j * nr + i]
                if v is None or v != v:
                    break
                rects.append((j, at, at + v, i))
                at += v
                ends.append(at)
        result = _dbl(mids)
    else:
        for b in range(nbars):
            v = hs[b]
            ends.append(0.0)
            if v is not None and v == v:
                rects.append((b % len(edges), min(0.0, v), max(0.0, v), b % nr if kind == "beside" else b))
                ends.append(v)
        if quirk:
            nrow = -(-len(mids) // nc)
            if (len(mids) > nc and len(mids) % nc) or (len(mids) < nc and nc % len(mids)):
                from .parse import parse
                sess.warn("data length [%d] is not a sub-multiple or multiple of the number of columns [%d]"
                          % (len(mids), nc), parse("matrix(w.m, ncol = NC)")[0])
            result = _dbl([mids[i % len(mids)] for i in range(nrow * nc)], {"dim": RVector("integer", [nrow, nc])})
        else:
            result = _dbl(mids, {"dim": RVector("integer", [nr, nc] if kind == "beside" else [nbars, 1])})
    if not plot:
        return result
    # (the bars' names: names.arg, else height's names or column names; one per bar, or per group or column)
    ngroups = nbars if kind == "vector" else nc
    names = _arg(args, "names.arg")
    if names in (MISSING, NULL):
        dn = height.attrs.get("dimnames") if height.attrs else None
        if kind == "vector":
            nm = height.attrs.get("names") if height.attrs else None
            if nm is None and isinstance(dn, RList) and dn.data and isinstance(dn.data[0], RVector):
                nm = dn.data[0]
        else:
            nm = dn.data[1] if isinstance(dn, RList) and len(dn.data) == 2 and isinstance(dn.data[1], RVector) else None
        labels = None if nm is None else _strings(nm, "barplot() names", na="NA")
    else:
        labels = _strings(names, "barplot(names.arg =)", na="NA")
        if kind == "beside" and not quirk and len(labels) == nbars:
            ngroups = nbars
        elif len(labels) != ngroups and len(labels) == 1 and labels[0] in ("", "NA"):
            raise NotSupported("barplot(names.arg = NA)")
        if len(labels) != ngroups:
            e = RError("incorrect number of names", _method_call("barplot.default", call))
            e.frames = ["barplot", "barplot.default"]
            raise e
    span = [edges[0][0], edges[-1][1]]
    main = _string1(_arg(args, "main"), "barplot(main =)")
    xlab = _string1(_arg(args, "xlab"), "barplot(xlab =)") or ""
    ylab = _string1(_arg(args, "ylab"), "barplot(ylab =)") or ""
    xlim, ylim = _limits(args, "barplot", (("xlim", "x"), ("ylim", "y")), "plot.window(xlim, ylim, log = log, ...)",
                         ["barplot", "barplot.default"])
    if horiz:
        value, along = _value_window(xlim, ends), _window(ylim, span, "y")
        usr = tuple(value) + tuple(along)
    else:
        along, value = _window(xlim, span, "x"), _value_window(ylim, ends)
        usr = tuple(along) + tuple(value)
    if not all(math.isfinite(v) for v in value):
        raise _error("need finite '%slim' values" % ("x" if horiz else "y"), "plot.window(xlim, ylim, log = log, ...)",
                     ["barplot", "barplot.default", "plot.window"])
    # The renderer needs a finite span and a representable tick step.
    from .pretty import XMIN
    span = abs(value[1] - value[0])
    if not math.isfinite(span) or span < XMIN:
        raise NotSupported("barplot() with this extreme value range")
    sess.visible = False
    page = _bars_page(sess, args, usr, xlab, ylab, main, "barplot")
    ncol = nr if kind in ("stacked", "beside") else nbars
    fills = _fills(args, "barplot", call, ncol)
    greys = _greys(ncol) if kind != "vector" else None
    border = _border(args, "barplot", call)
    for b, lo, hi, c in rects:
        a, z = edges[b]
        box = (lo, a, hi, z) if horiz else (a, lo, z, hi)
        page.items.append(("rect", [box], fills[c] or (greys[c] if greys else "#bebebe"), border))
    if labels is not None:
        if kind == "beside" and not quirk and len(labels) != nbars:
            at = [sum(mids[g * nr:(g + 1) * nr]) / nr for g in range(nc)]
        else:
            at = mids[:len(labels)]
        page.items.append(("axis", 2 if horiz else 1, at, labels[:len(at)], None))
    sess.visible = False
    return result


def _fivenum(v):
    """Tukey's five numbers of sorted v (?fivenum)."""
    n = len(v)
    n4 = math.floor((n + 3) / 2) / 2
    d = [1, n4, (n + 1) / 2, n + 1 - n4, n]
    return [0.5 * (v[math.floor(e) - 1] + v[math.ceil(e) - 1]) for e in d]


def _box_stats(v, coef, names=None):
    """boxplot.stats(v, coef): (stats, n, conf, out, out_names), NA removed (?boxplot.stats).  With an IQR that is
    NaN (Inf - Inf), the values that aren't finite are the outliers, as R 4.5.3's (boxplot(c(1, Inf, Inf))'s out
    is Inf Inf, its whiskers 1)."""
    keep = [(e, None if names is None else names[i]) for i, e in enumerate(v) if e is not None and e == e]
    xs = sorted(e for e, _ in keep)
    n = len(xs)
    if n == 0:
        return [None] * 5, 0, [None, None], [], []
    stats = _fivenum(xs)
    iqr = stats[3] - stats[1]
    out = []
    if coef > 0:
        if iqr == iqr:
            lo, hi = stats[1] - coef * iqr, stats[3] + coef * iqr
            beyond = lambda e: e < lo or e > hi
        else:
            beyond = lambda e: not math.isfinite(e)
        out = [(e, nm) for e, nm in keep if beyond(e)]
        if out:
            inside = [e for e in xs if not beyond(e)]
            if not inside:
                raise NotSupported("boxplot() of a group whose values are all outliers")
            stats[0], stats[4] = min(inside), max(inside)
    conf = [stats[2] - 1.58 * iqr / math.sqrt(n), stats[2] + 1.58 * iqr / math.sqrt(n)]
    return stats, n, conf, [e for e, _ in out], [nm for _, nm in out]


def _numbers_named(v, what):
    """_plain_numbers(v), and v's names (None when it has none)."""
    if isinstance(v, RVector) and v.attrs and "class" in v.attrs and v.attrs["class"].data != ["factor"]:
        # (a date's statistics are dates)
        raise NotSupported("%s of an object of class \"%s\"" % (what, v.attrs["class"].data[0]))
    xs = _plain_numbers(v, what)
    nm = v.attrs.get("names") if isinstance(v, RVector) and v.attrs else None
    return xs, (None if nm is None else ["" if e is None else e for e in nm.data])


# (boxplot.default's formals other than x and ..., and the formula method's data and subset: every other named
# argument goes to the drawing (?boxplot: "graphical parameters"), never a group of its own, R 4.5.3)
_BOX_FORMALS = ("range", "width", "varwidth", "notch", "outline", "names", "plot", "border", "col", "log", "pars",
                "ann", "horizontal", "add", "at", "data", "subset", "na.action", "drop", "sep", "lex.order")


# (what boxplot() draws with; and the arguments whose default is accepted, though nothing else is)
_BOX_DRAWN = ("x", "range", "outline", "names", "plot", "border", "col", "log", "horizontal", "data", "subset",
              "main", "xlab", "ylab", "xlim", "ylim", "at", "add", "notch")
_BOX_DEFAULTS = {"varwidth": False, "ann": True, "axes": True}
_BOX_PARS = ("main", "xlab", "ylab", "xlim", "ylim")
# (the drawing function boxplot() calls, as R names it in its errors and warnings: the arguments ?bxp gives it)
_BXP_FRAMES = ["boxplot", "boxplot.default", "do.call", "<Anonymous>"]


def _bxp_call():
    from .values import RClosure
    definition = _call("function(z, notch = FALSE, width = NULL, varwidth = FALSE, outline = TRUE) NULL")
    return Lang(RClosure(definition, None, None), [])


def _box_drawable(args):
    """Refuse what boxplot() would draw without: every option it doesn't implement, rather than a plot that
    silently ignores it (R 4.5.3: yaxs = "i" changes the limits). The arguments with pars' elements added, each
    where the call doesn't give it itself (R 4.5.3: boxplot(1:3, ylim = c(0, 5), pars = list(ylim = c(0, 10)))
    draws 0 to 5)."""
    pars = _arg(args, "pars")
    if pars not in (MISSING, NULL):
        nm = pars.attrs.get("names") if pars.attrs else None
        for n, v in zip(nm.data if nm is not None else [None] * len(pars.data), pars.data):
            if n not in _BOX_PARS:
                raise NotSupported("boxplot(pars =) with %s" % (n or "an unnamed element"))
            if _arg(args, n) is MISSING:
                args = args + [(n, v)]
        args = [(n, v) for n, v in args if n != "pars"]
    for n, v in args:
        if n is None or n in _BOX_DRAWN or v is MISSING or v is NULL:
            continue
        if n in _BOX_DEFAULTS and isinstance(v, RVector) and v.type == "logical" and v.data == [_BOX_DEFAULTS[n]]:
            continue
        raise NotSupported("boxplot(%s =)" % n)
    return args


def _box_formula(sess, x, args):
    """boxplot(y ~ g, data, subset): the groups of y by g's levels, as the formula method's split (R 4.5.3)."""
    data = _arg(args, "data")
    if data in (MISSING, NULL):
        # (data is the formula method's second formal: an unnamed argument after the formula, R 4.5.3)
        rest = [v for n, v in args if n is None and v is not MISSING]
        data = rest[0] if rest else data
    lhs = x.args[0][1] if len(x.args) == 2 else None
    rhs = x.args[-1][1]
    if not isinstance(lhs, Sym) or not isinstance(rhs, Sym):
        raise NotSupported("boxplot() of this formula")

    return _grouped_boxes(_formula_var(sess, data, lhs.name), _formula_var(sess, data, rhs.name), args)


def _formula_var(sess, data, name):
    if isinstance(data, RList):
        names = data.attrs["names"].data if data.attrs and "names" in data.attrs else []
        if name in names:
            return data.data[names.index(name)]
    elif data not in (MISSING, NULL):
        raise NotSupported("a formula with data other than a list or data frame")
    return sess.evaluate(Sym(name))


def _formula_rows(n, args):
    rows = range(n)
    subset = _arg(args, "subset")
    if subset not in (MISSING, NULL):
        if isinstance(subset, RVector) and subset.type == "logical" and subset.data and not subset.attrs:
            keep = [subset.data[i % len(subset.data)] for i in rows]
            if any(e is None for e in keep):
                raise NotSupported("a formula subset with NA")
            rows = [i for i in rows if keep[i]]
        elif isinstance(subset, RVector) and subset.type in ("integer", "double") and not subset.attrs and all(
                e is not None and e == e and float(e).is_integer() and 1 <= e <= n for e in subset.data):
            rows = [int(e) - 1 for e in subset.data]
        else:
            raise NotSupported("a formula subset of this kind of value")
    return rows


def _grouped_boxes(y, g, args):
    ys, ynames = _numbers_named(y, "boxplot()")
    from .factors import is_factor, levels_of, _sorted_unique
    from .base import coerce_elt
    if not (is_factor(g) or (isinstance(g, RVector) and g.type in ("character", "logical", "integer", "double")
                              and not (g.attrs and set(g.attrs) - {"names"}))):
        raise NotSupported("boxplot() grouped by this kind of value")
    if len(g.data) != len(ys):
        raise NotSupported("boxplot() of a formula whose variables differ in length")
    rows = _formula_rows(len(ys), args)
    if is_factor(g):
        levels = list(levels_of(g))
        codes = [None if e is None else e - 1 for e in g.data]
    else:
        # (factor(g)'s levels, of the rows kept: strings in R's collation, numbers and logicals by value, R 4.5.3)
        levels = _sorted_unique(RVector(g.type, [g.data[i] for i in rows]))
        index = {lev: k for k, lev in enumerate(levels)}
        codes = [None if e is None or (g.type == "double" and e != e) else index.get(coerce_elt(e, g.type, "character"))
                 for e in g.data]
    groups = [(lev, [], None if ynames is None else []) for lev in levels]
    for i in rows:
        if codes[i] is not None:
            _, values, names = groups[codes[i]]
            values.append(ys[i])
            if names is not None:
                names.append(ynames[i])
    return groups


def _box_groups(sess, call, args):
    """boxplot()'s groups: [(name, values, names)], and whether names came from the arguments themselves."""
    x = _arg(args, "x")
    from .formula import is_formula
    if is_formula(x):
        return _box_formula(sess, x, args)
    for n in ("data", "subset"):
        if _arg(args, n) not in (MISSING, NULL):
            raise NotSupported("boxplot(%s =) without a formula" % n)
    if isinstance(x, RList):
        # (a list or data frame: its elements the groups, its names theirs ("" where one has none), else 1, 2, ...)
        nm = x.attrs.get("names").data if x.attrs and x.attrs.get("names") else None
        groups = []
        for i, e in enumerate(x.data):
            vals, vn = _numbers_named(e, "boxplot()")
            groups.append(((nm[i] or "") if nm is not None else str(i + 1), vals, vn))
        return groups
    if isinstance(x, RVector) and x.attrs and x.attrs.get("dim") is not None:
        raise NotSupported("boxplot() of a matrix")
    # (list(x, ...)'s unnamed elements are the groups; with any named one (a graphical parameter) in it, their
    # names are "", else 1, 2, ... (R 4.5.3: boxplot(1:3, main = "X")'s name is ""))
    unnamed = [v for n, v in args if n is None and v is not MISSING]
    named_dots = any(n is not None and n != "x" and n not in _BOX_FORMALS and v is not MISSING for n, v in args)
    groups = []
    for i, v in enumerate([x] + unnamed):
        if isinstance(v, RList) or (isinstance(v, RVector) and v.attrs and v.attrs.get("dim") is not None):
            raise NotSupported("boxplot() of a list or matrix after its first argument")
        vals, vn = _numbers_named(v, "boxplot()")
        groups.append(("" if named_dots else str(i + 1), vals, vn))
    return groups


def _box_dots(sess, args, scoped=("subset",)):
    """boxplot()'s `...` arrive unevaluated (eval.LAZY_DOTS): a formula's subset is evaluated with the data frame's
    columns first, as the formula method's model frame does (R 4.5.3: y <- 1:4; d <- data.frame(y = y + 2, ...);
    boxplot(y ~ g, data = d, subset = y > 2) keeps d's rows where d$y > 2); every other one in the call's order."""
    from .eval import LazyArg, force_arg
    from .formula import is_formula
    x = _arg(args, "x")
    data = _arg(args, "data")
    forced = None
    if is_formula(x) and data in (MISSING, NULL):
        # (the formula method's data, given by position: forced once, before subset needs it)
        rest = [v for n, v in args if n is None and v is not MISSING]
        if rest and isinstance(rest[0], LazyArg):
            forced = rest[0]
            data = force_arg(sess, forced)
        elif rest:
            data = rest[0]
    out = []
    for name, v in args:
        if v is forced and forced is not None:
            v = data
        elif isinstance(v, LazyArg):
            if name in scoped and is_formula(x) and isinstance(data, RList):
                from .withdata import _scope
                scope = _scope(data)
                if isinstance(scope, dict):
                    sess.note_bindings(scope)
                sess.scopes.append((scope, len(sess.stacks)))
                try:
                    v = sess.evaluate(v.expr)
                finally:
                    sess.scopes.pop()
            else:
                v = force_arg(sess, v)
        out.append((name, v))
    return out


def _formula_method_args(sess, call, args):
    """boxplot()'s arguments, with the formula method's formula and data (its formals before ..., so shortened names
    match too, R 4.5.3: boxplot(form = y ~ g, dat = d)) under x and data, evaluated: they arrive unevaluated among
    the `...`, and subset is to be found in the data. R dispatches on the first argument alone: after data =, or if
    it isn't a formula, boxplot.default has no x."""
    from .eval import LazyArg, force_arg
    from .formula import is_formula
    force = lambda v: force_arg(sess, v) if isinstance(v, LazyArg) else v
    x = _arg(args, "x")
    if x is MISSING:
        given = [(n, v) for n, v in args if v is not MISSING]
        name, x = given[0] if given else (None, MISSING)
        x = force(x)
        if not is_formula(x):
            err = RError('argument "x" is missing, with no default', _method_call("boxplot.default", call))
            err.frames = ["boxplot", "boxplot.default"]
            raise err
        if not name or not "formula".startswith(name):
            raise NotSupported("boxplot() of a formula under this name")
        args = [("x", x)] + [(n, v) for n, v in args if n not in ("x", name)]
    if is_formula(x):
        short = [n for n, v in args if n and n != "formula" and "formula".startswith(n)]
        named = [n for n, v in args if n and "data".startswith(n) and v is not MISSING]
        if short or "data" not in named and len(named) > 1:
            raise NotSupported("boxplot() with these shortened argument names")
        if named and "data" not in named:
            args = [("data", force(v)) if n == named[0] else (n, v) for n, v in args if n != "data"]
    return args


def boxplot(sess, call, args):
    """boxplot(x, ...): each group's boxplot.stats(), drawn as boxes."""
    from .formula import is_formula
    args = _formula_method_args(sess, call, args)
    args = _box_dots(sess, args)
    if is_formula(_arg(args, "x")):
        return _under(["boxplot", "boxplot.formula"], ["boxplot", "boxplot.default"],
                      lambda: _boxplot(sess, call, args))
    return _boxplot(sess, call, args)


def _boxplot(sess, call, args, groups=None):
    for n in ("na.action", "drop", "sep", "lex.order"):
        # (the formula method's, which change the groups even with plot = FALSE)
        if _arg(args, n) not in (MISSING, NULL):
            raise NotSupported("boxplot(%s =)" % n)
    if _arg(args, "pars") not in (MISSING, NULL) and not isinstance(_arg(args, "pars"), RList):
        raise NotSupported("boxplot(pars =) other than a list")
    horiz = _yes(args, "horizontal", "boxplot", False)
    outline = _yes(args, "outline", "boxplot", True)
    log = _arg(args, "log")
    if log not in (MISSING, NULL) and not (isinstance(log, RVector) and log.type == "character"
                                           and log.data == [""]):
        # (a log axis is not drawn yet: refused rather than drawn on a linear scale)
        raise NotSupported("boxplot(log =)")
    rng = _arg(args, "range")
    if rng in (MISSING, NULL):
        coef = 1.5
    else:
        vals = _numbers(rng, "boxplot(range =)")
        if len(vals) != 1:
            raise NotSupported("boxplot(range =) other than one value")
        coef = vals[0]
    if groups is None:
        groups = _box_groups(sess, call, args)
    frames = ["boxplot", "boxplot.default", "boxplot.stats"]
    if coef is None or coef != coef:
        raise _error("missing value where TRUE/FALSE needed", "if (coef < 0) stop(\"'coef' must not be negative\")",
                     frames)
    if coef < 0:
        raise _error("'coef' must not be negative", "boxplot.stats(unclass(groups[[i]]), range)", frames)
    names_arg = _arg(args, "names")
    m = len(groups)
    if names_arg not in (MISSING, NULL):
        if not isinstance(names_arg, RVector) or names_arg.attrs:
            raise NotSupported("boxplot(names =) of this kind of value")
        if len(names_arg.data) > m:
            raise _error("'names' attribute [%d] must be the same length as the vector [%d]" % (len(names_arg.data), m),
                         "attr(groups, \"names\") <- names", ["boxplot", "boxplot.default"])
        # (the names as given, their type kept, R 4.5.3: names = 1:2 gives integers, names = "A" for two groups "A")
        result_names = RVector(names_arg.type, list(names_arg.data))
        labels = _strings(names_arg, "boxplot(names =)")
    else:
        labels = [nm for nm, _, _ in groups]
        result_names = RVector("character", labels)
    stats, ns, confs, outs, out_names, grp = [], [], [], [], [], []
    for k, (_, vals, vn) in enumerate(groups):
        s, n, c, o, onm = _box_stats(vals, coef, vn)
        stats.extend(s)
        ns.append(float(n))
        confs.extend(c)
        outs.extend(o)
        out_names.extend("" if e is None else e for e in onm)
        grp.extend([float(k + 1)] * len(o))
    out_attrs = {"names": RVector("character", out_names)} if any(out_names) else None
    result = _named_list([("stats", _dbl(stats, {"dim": RVector("integer", [5, m])})), ("n", _dbl(ns)),
                          ("conf", _dbl(confs, {"dim": RVector("integer", [2, m])})), ("out", _dbl(outs, out_attrs)),
                          ("group", _dbl(grp)), ("names", result_names)])
    plot = _arg(args, "plot")
    if plot is not MISSING and not _flag(plot, _IF_PLOT, ["boxplot", "boxplot.default"], "boxplot(plot =)"):
        return result
    args = _box_drawable(args)
    if names_arg not in (MISSING, NULL) and len(labels) < m:
        raise NotSupported("boxplot(names =) of fewer names than groups")
    notch = _arg(args, "notch")
    notch = notch not in (MISSING, NULL) and _flag(notch, "if (notch) z$conf[is.finite(z$conf)]", _BXP_FRAMES,
                                                   "boxplot(notch =)")
    at = _arg(args, "at")
    if at in (MISSING, NULL):
        at = [float(k + 1) for k in range(m)]
    else:
        at = _numbers(at, "boxplot(at =)")
        if len(at) != m:
            e = RError("'at' must have same length as 'z$n', i.e. %d" % m, _bxp_call())
            e.frames = _BXP_FRAMES
            raise e
        if any(e is None or not math.isfinite(e) for e in at):
            raise NotSupported("boxplot(at =) with a missing or infinite position")
    add = _arg(args, "add")
    add = add not in (MISSING, NULL) and _flag(add, "if (!add) {\n    NULL\n}", _BXP_FRAMES, "boxplot(add =)")
    # (the formula method labels the axes with its variables, ?boxplot's mklab)
    xlab, ylab = "", ""
    from .formula import is_formula
    x = _arg(args, "x")
    if is_formula(x):
        ylab, xlab = x.args[0][1].name, x.args[-1][1].name
        if horiz:
            xlab, ylab = ylab, xlab
    if _arg(args, "xlab") is not MISSING:
        xlab = _string1(_arg(args, "xlab"), "boxplot(xlab =)") or ""
    if _arg(args, "ylab") is not MISSING:
        ylab = _string1(_arg(args, "ylab"), "boxplot(ylab =)") or ""
    main = _string1(_arg(args, "main"), "boxplot(main =)")
    if add:
        # (on the current plot, whose window and titles stay: xlim, ylim and the titles are not used, R 4.5.3)
        _open(sess)
        page = _page(sess)
        if page is None:
            raise _error("plot.new has not been called yet", "xypolygon(xx, yy, lty = \"blank\", col = boxfill[i])",
                         _BXP_FRAMES + ["bplt", "xypolygon"])
        if page.log:
            raise NotSupported("boxplot(add = TRUE) on a logarithmic axis")
    else:
        if horiz:
            ylim, xlim = _limits(args, "boxplot", (("ylim", "x"), ("xlim", "y")),
                                 "plot.window(ylim = xlim, xlim = ylim, log = log, xaxs = pars$yaxs)", _BXP_FRAMES)
        else:
            xlim, ylim = _limits(args, "boxplot", (("xlim", "x"), ("ylim", "y")),
                                 "plot.window(xlim = xlim, ylim = ylim, log = log, yaxs = pars$yaxs)", _BXP_FRAMES)
        # (notch = TRUE: the notches' ends count in the value axis's range)
        values = stats + (outs if outline else []) + (confs if notch else [])
        along = _window(xlim, [min(at) - 0.5, max(at) + 0.5], "x")
        value = _window(ylim, values, "y")
        page = _bars_page(sess, args, value + along if horiz else along + value, xlab, ylab, main, "boxplot")
    fills = _fills(args, "boxplot", call, m)
    border = _border(args, "boxplot", call)
    put = (lambda item: _add(sess, page, item)) if add else page.items.append
    # (a box is 0.8 wide, a lone one 0.4; the whiskers' ends half that, and so is a notch's waist)
    half = 0.4 if m > 1 else 0.2

    def line(u0, v0, u1, v1, lwd=1.0, lty=1):
        # (from group position u0 and value v0 to u1 and v1, in the border's colour)
        if border != "none":
            put(("xy", [(v0, u0), (v1, u1)] if horiz else [(u0, v0), (u1, v1)], "l",
                 {"col": border, "lwd": lwd, "lty": lty, "pch": None, "cex": 1}))

    from .parse import parse
    outside = False
    for k in range(m):
        s, c = stats[5 * k:5 * k + 5], confs[2 * k:2 * k + 2]
        u, a, z = at[k], at[k] - half, at[k] + half
        if s[2] is None:
            continue  # (a group without values: its place and its name, no box)
        if notch and any(e is not None and not math.isfinite(e) for e in c):
            raise NotSupported("boxplot(notch = TRUE) with infinite values")
        cut = notch and None not in c
        if cut:
            outside = outside or c[0] < s[1] or c[1] > s[3]
            us = [a, z, z, u + half / 2, z, z, a, a, u - half / 2, a]
            vs = [s[1], s[1], c[0], s[2], c[1], s[3], s[3], c[1], s[2], c[0]]
            put(("polygon", vs if horiz else us, us if horiz else vs, fills[k] or "#d3d3d3", border))
        else:
            put(("rect", [(s[1], a, s[3], z) if horiz else (a, s[1], z, s[3])], fills[k] or "#d3d3d3", border))
        waist = half / 2 if cut else half
        line(u - waist, s[2], u + waist, s[2], lwd=3.0)
        for end, hinge in ((s[0], s[1]), (s[4], s[3])):
            if end != hinge:
                line(u, end, u, hinge, lty=2)
            line(u - half / 2, end, u + half / 2, end)
        # (each infinity named once, R 4.5.3: boxplot(c(1, Inf, Inf)) has "Outlier (Inf) in boxplot 1 is not drawn")
        inf = list(dict.fromkeys(v for v, g in zip(outs, grp) if g == k + 1 and not math.isfinite(v))) if outline else []
        if inf:
            # (an infinite outlier isn't drawn, and R says so, group by group)
            sess.warn("Outlier%s (%s) in boxplot %d %s not drawn" % (
                "s" if len(inf) > 1 else "", ", ".join("Inf" if v > 0 else "-Inf" for v in inf), k + 1,
                "are" if len(inf) > 1 else "is"),
                parse("bplt(at[i], wid = width[i], stats = z$stats[, i], out = z$out[z$group == i])")[0])
    if outside:
        sess.warn("some notches went outside hinges ('box'): maybe set notch=FALSE", _bxp_call())
    # (the outliers as points, and the groups' names under their boxes, R 4.5.3's bxp)
    if outline and outs and border != "none":
        style = dict(_style([], "boxplot", "bxp(...)", ["boxplot"]), col=border)
        pts = [((v, at[int(g) - 1]) if horiz else (at[int(g) - 1], v)) for v, g in zip(outs, grp) if math.isfinite(v)]
        if pts:
            put(("xy", pts, "p", style))
    # (a lone box has no name under it, R 4.5.3, whatever names = is)
    shown = [(at[k], w) for k, w in enumerate(labels[:m]) if w and m > 1]
    if not add:
        # (the groups' axis: their names at their places, and no numbers)
        order = sorted(shown, key=lambda pair: pair[0])
        ticks = [p for p, _ in order], [w for _, w in order]
        if horiz:
            page.yaxis = ticks
        else:
            page.xaxis = ticks
    elif shown:
        put(("axis", 2 if horiz else 1, [p for p, _ in shown], [w for _, w in shown], None))
    sess.visible = False
    return result


# ---------------------------------------------------------------- plot methods

def _without(args, *names):
    return [(n, v) for n, v in args if n not in names]


def _plot_factor(sess, call, args):
    """A factor alone gives bars for table(x), with a numeric response it gives one box per level."""
    x, y = _arg(args, "x"), _arg(args, "y")
    dots = _without(args, "x", "y")
    if y is MISSING:
        from .tables import table
        counts = table(sess, Lang(sym("table"), [(None, sym("x"))]), [(None, x)])
        # The positions, edges, rectangle coordinates and labels of the bars, one per level.
        with mem.reserve(len(counts.data), "double", (10 * len(counts.data), "double")):
            return _under(["plot", "plot.factor"], ["barplot"], lambda: barplot(
                sess, _call("barplot(table(x), axisnames = axisnames, ...)"), [("height", counts)] + dots))
    return _factor_boxes(sess, call, x, y, dots + [("xlab", _cv("x")), ("ylab", _cv("y"))])


def _factor_boxes(sess, call, x, y, args):
    _only(args, ("xlab", "ylab", "ylim", "main", "col", "border", "horizontal", "range", "outline", "names",
                 "subset"), "plot.factor")
    if not isinstance(y, RVector) or y.type not in ("integer", "double") or (y.attrs and set(y.attrs) - {"names"}):
        raise NotSupported("plot() of a factor with this response")
    with mem.reserve(len(x.data), "double", (len(x.data), "integer"), (len(x.attrs["levels"].data) * 12, "double")):
        return _under(["plot", "plot.factor", "boxplot", "boxplot.formula"], ["boxplot", "boxplot.default"],
                      lambda: _boxplot(sess, call, _box_dots(sess, args), _grouped_boxes(y, x, args)))


def _plot_formula(sess, call, args):
    """Resolve y ~ x in data first, preserving the individual axes' missing values (R 4.5.3)."""
    from .factors import factor, is_factor
    f, data = _arg(args, "x"), _arg(args, "data")
    if len(f.args) != 2:
        raise NotSupported("plot() of this formula or data")
    lhs, rhs = f.args[0][1], f.args[1][1]
    grouped = (isinstance(rhs, Lang) and isinstance(rhs.fn, Sym) and rhs.fn.name == "factor"
               and len(rhs.args) == 1 and rhs.args[0][0] is None)
    predictor = rhs.args[0][1] if grouped else rhs
    if not isinstance(lhs, Sym) or not isinstance(predictor, Sym):
        raise NotSupported("plot() of this formula")

    y, x = _formula_var(sess, data, lhs.name), _formula_var(sess, data, predictor.name)
    if grouped:
        x = factor(sess, rhs, [("x", x)])
    if not all(isinstance(v, RVector) for v in (x, y)) or len(x.data) != len(y.data):
        raise NotSupported("plot() of a formula without two vectors of the same length")
    dots = _without(args, "x", "data") + [("xlab", _cv(fmt.deparse(rhs))), ("ylab", _cv(lhs.name))]
    if is_factor(x):
        _factor_boxes(sess, call, x, y, dots)
    else:
        if any(v.attrs and set(v.attrs) - {"names"} for v in (x, y)):
            raise NotSupported("plot() of a formula with these attributes")
        subset = _arg(args, "subset")
        size = max(len(x.data), len(subset.data) if isinstance(subset, RVector) else 0)
        with mem.reserve(size, "integer", (5 * size, "double")):
            if subset not in (MISSING, NULL):
                rows = _formula_rows(len(x.data), args)
                x, y = (RVector(v.type, [v.data[i] for i in rows]) for v in (x, y))
            _plot_default(sess, call, [("x", x), ("y", y)] + _without(dots, "subset"))
    sess.visible = False
    return NULL


def _plot_table(sess, call, args):
    """A one-way table: spikes at the numeric levels in increasing order, else at 1, 2, ..."""
    from .access import _parse_number
    x = _arg(args, "x")
    if "dim" not in x.attrs or len(x.attrs["dim"].data) != 1:
        raise NotSupported("plot() of a multi-way table (mosaic plot)")
    dn = x.attrs.get("dimnames")
    if not x.data or not isinstance(dn, RList) or not dn.data or not isinstance(dn.data[0], RVector):
        raise NotSupported("plot() of an empty or unlabelled table")
    if any(v is None or not math.isfinite(v) or v < 0 for v in x.data):
        raise NotSupported("plot() of a table with negative or non-finite entries")
    with mem.reserve(len(x.data), "double", (len(x.data), "integer"), (4 * len(x.data), "double")):
        labels = dn.data[0].data
        numeric = True
        positions = [_parse_number(s) for s in labels]
        if any(p is None or p is False or math.isnan(p) for p in positions):
            positions = [float(i + 1) for i in range(len(labels))]
            numeric = False
        if not all(math.isfinite(p) for p in positions):
            raise NotSupported("plot() of a table with infinite positions")
        order = sorted(range(len(positions)), key=lambda i: positions[i])
        xs = _dbl(positions[i] for i in order)
        ys = _dbl(x.data[i] for i in order)
        xlab = dn.attrs["names"].data[0] if dn.attrs and "names" in dn.attrs else ""
        dots = _without(args, "x", "type")
        kind = _string1(_arg(args, "type"), "plot.table(type =)") or "h"
        if _arg(dots, "lwd") is MISSING:
            dots.append(("lwd", _dv(2)))
        defaults = [("xlab", _cv(xlab)), ("ylab", _cv(_label(call, "x", _plot_sig()))),
                    ("ylim", _dv(0, max(ys.data)))]
        _plot_default(sess, call, [("x", xs), ("y", ys), ("type", _cv("n" if kind == "h" else kind))] +
                      dots + defaults)
        page = _page(sess)
        page.frame = numeric  # (names that aren't numbers: no box around the plot, R 4.5.3)
        page.xaxis = (xs.data, ["NA" if labels[i] is None else labels[i] for i in order])
        if kind == "h":
            style = _style(dots, "plot.table", "plot.xy(xy, type, ...)", ["plot", "plot.table"])
            quads = [(p, 0, p, h) for p, h in zip(xs.data, ys.data)]
            page.items.append(("segments", quads, style["col"], 0, style["lwd"], 0.0, 0.0))
        return xs


# ---------------------------------------------------------------- quantile plots

def _ppoints(n, a):
    """Plotting positions for n order statistics, including the small-sample correction through n = 10."""
    if a is None:
        a = 0.375 if n <= 10 else 0.5
    return ((i - a) / (n + 1 - 2 * a) for i in range(1, n + 1))


def ppoints(sess, call, args):
    v = _arg(args, "n")
    if not isinstance(v, (RVector, RList)) or not v.data:
        raise NotSupported("ppoints(n =) of this kind of value")
    n = len(v.data)
    if n == 1:
        size = _number1(v, "ppoints(n =)", None)
        if not math.isfinite(size) or not size.is_integer() or (v.attrs and "class" in v.attrs):
            raise NotSupported("ppoints(n =) other than a finite integer")
        n = max(0, int(size))
    a = _number1(_arg(args, "a"), "ppoints(a =)", None)
    if a is not None and not 0 <= a < 1:
        raise NotSupported("ppoints(a =) outside [0, 1)")
    with mem.reserve(n, "double"):
        return _dbl(_ppoints(n, a))


def _sample(v, fn):
    if not (isinstance(v, RVector) and v.type in ("logical", "integer", "double")
            and not (v.attrs and set(v.attrs) - {"names"})):
        raise NotSupported("%s() of this kind of sample" % fn)
    return v


def _qq_flag(args, name, fn):
    v = _arg(args, name)
    if v is MISSING:
        return name == "plot.it"
    if not isinstance(v, RVector) or len(v.data) != 1 or v.data[0] is None or v.data[0] != v.data[0]:
        raise NotSupported("%s(%s =) other than one truth value" % (fn, name))
    return _flag(v, "if (%s) NULL" % name, [fn], "%s(%s =)" % (fn, name))


def _qq_result(sess, x, y):
    sess.visible = False
    return _named_list([("x", x), ("y", y)])


def qqnorm(sess, call, args):
    """Assign qnorm(ppoints(n)) in stable rank order, leaving missing positions in the original sample."""
    from .dist import qnorm
    y = _sample(_arg(args, "y"), "qqnorm")
    size = len(y.data)
    with mem.reserve(size, "double", (size, "integer"), (4 * size, "double")):
        order = [i for i, v in enumerate(y.data) if v is not None and v == v]
        n = len(order)
        if not n:
            err = RError("y is empty or has only NAs", _method_call("qqnorm.default", call))
            err.frames = ["qqnorm", "qqnorm.default"]
            raise err
        order.sort(key=lambda i: y.data[i])
        scores = [None] * size
        for i, p in zip(order, _ppoints(n, None)):
            scores[i] = qnorm(p, 0.0, 1.0, True, False)
        x = RVector("double", scores)
        swap = _qq_flag(args, "datax", "qqnorm")
        if _qq_flag(args, "plot.it", "qqnorm"):
            dots = _without(args, "y", "plot.it", "datax", "ylim", "xlab", "ylab")
            xl = _arg(args, "xlab", _cv("Theoretical Quantiles"))
            yl = _arg(args, "ylab", _cv("Sample Quantiles"))
            lim = _arg(args, "ylim", _dv(y.data[order[0]], y.data[order[-1]]))
            if swap:
                if _arg(args, "xlim") is not MISSING:
                    raise NotSupported("qqnorm(datax = TRUE) with xlim")
                xl, yl = yl, xl
            plot_args = [("x", y if swap else x), ("y", x if swap else y), ("xlab", xl), ("ylab", yl),
                         ("xlim" if swap else "ylim", lim)] + dots + [("main", _cv("Normal Q-Q Plot"))]
            try:
                _plot_default(sess, call, plot_args)
            except RError as err:
                err.frames = ["qqnorm", "qqnorm.default"] + list(err.frames or [])
                raise
        return _qq_result(sess, y, x) if swap else _qq_result(sess, x, y)


def qqline(sess, call, args):
    """The line through two sample quantiles and their matching normal quantiles, on the current page."""
    from .dist import qnorm
    from .stats import _quantile1
    from .values import RBuiltin
    y = _sample(_arg(args, "y"), "qqline")
    dist = _arg(args, "distribution")
    if dist is not MISSING and not (isinstance(dist, RBuiltin) and dist.name == "qnorm"):
        raise NotSupported("qqline(distribution =) other than qnorm")
    probs = _numbers(_arg(args, "probs", _dv(0.25, 0.75)), "qqline(probs =)")
    if len(probs) != 2:
        err = RError("length(probs) == 2 is not TRUE", call)
        err.frames = ["qqline", "stopifnot"]
        raise err
    if any(p is None or not 0 <= p <= 1 for p in probs):
        raise NotSupported("qqline(probs =) outside [0, 1]")
    t = _number1(_arg(args, "qtype"), "qqline(qtype =)", 7)
    if t not in range(1, 10):
        raise NotSupported("qqline(qtype =) outside 1 to 9")
    with mem.reserve(len(y.data), "double"):
        values = sorted(float(v) for v in y.data if v is not None and v == v)
        ys = [_quantile1(values, p, int(t)) if values else math.nan for p in probs]
    xs = [qnorm(p, 0.0, 1.0, True, False) for p in probs]
    if _qq_flag(args, "datax", "qqline"):
        xs, ys = ys, xs
    slope = (ys[1] - ys[0]) / (xs[1] - xs[0]) if xs[0] != xs[1] else math.nan
    intercept = ys[0] - slope * xs[0]
    lty = _arg(args, "lty", _iv(1))
    if not isinstance(lty, RVector) or lty.data not in ([1], [2], ["solid"], ["dashed"]):
        raise NotSupported("qqline(lty =) other than solid or dashed")
    dashed = lty.data in ([2], ["dashed"])
    dots = _without(args, "y", "distribution", "datax", "probs", "qtype", "lty")
    _only(dots, ("col", "lwd"), "qqline")
    try:
        return abline(sess, call, [("a", _dv(intercept)), ("b", _dv(slope))] + dots, dashed=dashed)
    except RError as err:
        err.frames = ["qqline"] + list(err.frames or [])
        raise


def _interpolate(v, n, axis):
    """Sample the longer sorted vector at n equally spaced positions including both ends (approx)."""
    if not n:
        other = "y" if axis == "x" else "x"
        raise _error("'approx' requires n >= 1", "approx(1L:len%s, s%s, n = len%s)" % (axis, axis, other),
                     ["qqplot", "approx"])
    if n == 1:
        return _dv(v.data[0])
    step = (len(v.data) - 1) / (n - 1)
    out = [float(v.data[0])]
    for i in range(1, n - 1):
        at = 1 + i * step
        j = math.floor(at)
        lo, hi = v.data[j - 1], v.data[j]
        out.append(float(lo) if at == j else lo + (hi - lo) * (at - j))
    out.append(float(v.data[-1]))
    return RVector("double", out)


def qqplot(sess, call, args):
    """Two sorted samples, reducing the longer to the shorter one's length after removing missing values."""
    from .vecops import sort
    x, y = (_sample(_arg(args, name), "qqplot") for name in ("x", "y"))
    dots = _without(args, "x", "y", "plot.it")
    _check_dots(dots, ("xlab", "ylab", "xlim", "ylim", "main", "type"), "qqplot")
    with mem.reserve(len(x.data) + len(y.data), "double", (5 * min(len(x.data), len(y.data)), "double")):
        x, y = (sort(sess, call, [("x", v)]) for v in (x, y))
        if len(x.data) > len(y.data):
            x = _interpolate(x, len(y.data), "x")
        elif len(y.data) > len(x.data):
            y = _interpolate(y, len(x.data), "y")
        if _qq_flag(args, "plot.it", "qqplot"):
            for axis in ("x", "y"):
                if _arg(dots, axis + "lab") is MISSING:
                    dots.append((axis + "lab", _cv(_label(call, axis, _formals("qqplot")))))
            _plot_default(sess, call, [("x", x), ("y", y)] + dots)
        return _qq_result(sess, x, y)


ENTRIES = {"plot": plot, "points": points, "lines": lines, "abline": abline, "par": par, "dev.off": dev_off,
           "graphics.off": graphics_off, "text": text, "mtext": mtext, "title": title, "axis": axis, "box": box,
           "segments": segments, "arrows": arrows, "rect": rect, "polygon": polygon, "curve": curve,
           "layout": layout, "legend": legend, "matplot": matplot, "matpoints": matpoints, "matlines": matlines,
           "hist": hist, "barplot": barplot, "boxplot": boxplot,
           "ppoints": ppoints, "qqnorm": qqnorm, "qqplot": qqplot, "qqline": qqline}
