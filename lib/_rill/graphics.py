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
from .mat import dimnames, dims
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


class Page:
    """The current plot: its window (par("usr")), labels, and what was drawn on it, in order."""

    def __init__(self, usr, xlab, ylab, main):
        self.usr, self.xlab, self.ylab, self.main = usr, xlab, ylab, main
        self.items = []
        self.bare = False  # (a page whose plot() failed in plot.xy: started, with no axes, box or labels drawn)


def _page(sess):
    return getattr(sess, "graphics_page", None)


def _new_page(sess, page):
    """page becomes the current one; one the host hasn't been shown yet is shown first, as R shows each page."""
    show_figure(sess)
    sess.graphics_page = page
    sess.graphics_shown = False


def show_figure(sess):
    """Show the current page to the host, if it shows figures and the page changed since it was last shown."""
    page = _page(sess)
    if page is None or getattr(sess, "graphics_shown", True) or not getattr(sess, "shows_figures", False):
        return
    sess.graphics_shown = True
    _graphics.host_display(_Figure(page))


def end_cell(sess):
    """A notebook cell ended: its page was shown, and the next cell starts with none (as IRkernel's), also when
    showing it failed."""
    try:
        show_figure(sess)
    finally:
        sess.graphics_page = None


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
    """(xs, ys, whether y was given, whether x is a matrix of two or more columns) for plot(x, y), points(x, y) and
    lines(x, y): y missing means x against its index, or, for such a matrix, its first column against its second
    (?xy.coords; a y given takes the matrix as a vector, as R's)."""
    x, y = _arg(args, "x"), _arg(args, "y")
    if x is MISSING:
        raise NotSupported("%s() without x" % fn)
    xs = _numbers(x, "%s(x =)" % fn)
    if y is MISSING or y is NULL:
        d = dims(x)
        if d is not None and d[1] >= 2:
            return xs[:d[0]], xs[d[0]:2 * d[0]], False, True
        return [float(i) for i in range(1, len(xs) + 1)], xs, False, False
    ys = _numbers(y, "%s(y =)" % fn)
    if len(xs) != len(ys):
        if fn == "plot":
            raise _error("'x' and 'y' lengths differ", "xy.coords(x, y, xlabel, ylabel, log)",
                         ["plot", "plot.default", "xy.coords"])
        raise _error("'x' and 'y' lengths differ", "xy.coords(x, y)", frames + ["xy.coords"])
    return xs, ys, True, False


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
        # (a single value: R widens the window by 40% of it each way, or to -1..1 around 0, then by its 4%; R's
        #  par("usr") as a black box: 1.136 2.864 for 2, -1.08 1.08 for 0, the same for xlim = c(2, 2))
        lo, hi = (lo - 0.4 * abs(lo), hi + 0.4 * abs(hi)) if lo != 0 else (-1.0, 1.0)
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
    from .base import PLOT_DEFAULT
    return PLOT_DEFAULT


def _plot_default_args(call, args):
    """args, matched by R's generic plot(x, y, ...), matched again to plot.default's formals, as the method R
    dispatches to matches them: its errors under plot.default's call (R 4.5.3, plot(1:3, pan = 1) is "Error in
    plot.default(1:3, pan = 1) : argument 2 matches multiple formal arguments", Calls: plot)."""
    from .args import check_required, match
    sig = _plot_sig()
    probe = Lang(sym("plot.default"), list(args))
    try:
        plan = match(probe, sig, "plot.default")
        check_required(probe, sig, plan)
    except RError as err:
        if err.call is probe:
            err.call = Lang(sym("plot.default"), list(call.args))
            err.frames = ["plot"]
        raise
    return [(formal if formal is not None else name, v) for (name, v), formal in zip(args, plan)]


def plot(sess, call, args):
    """plot(x, y, ...) of numbers: plot.default's points, lines or both."""
    x = _arg(args, "x")
    cls = getattr(x, "attrs", None) and x.attrs.get("class")
    if cls is not None and not set(cls.data) <= {"Date", "difftime", "AsIs"}:
        # (an object R dispatches to its own plot method (lm, factor, data.frame, formula, ...): that method's
        # arguments, not plot.default's, which aren't matched here; dates go on to their refusal below; I(x), class AsIs,
        # has no plot method and is plot.default's, R 4.5.3: plot(I(1:3)) draws as plot(1:3))
        raise NotSupported("plot() of an object of class \"%s\"" % cls.data[0])
    args = _plot_default_args(call, args)
    # (the other arguments forced only now, after plot.default's matching: R 4.5.3, plot(1:3, y = stop("y"),
    # pan = 1) is the matching error, never y's)
    from .eval import LazyArg, force_arg
    args = [(name, force_arg(sess, v) if isinstance(v, LazyArg) else v) for name, v in args]
    frames = ["plot", "plot.default", "plot.xy"]
    own = ("x", "y", "type", "xlim", "ylim", "main", "xlab", "ylab")
    _check_dots(args, own, "plot")
    for n in ("log", "sub", "asp"):
        if _arg(args, n) is not MISSING:
            raise NotSupported("plot(%s =)" % n)
    for n in ("x", "y"):
        if has_class(_arg(args, n), "Date") or has_class(_arg(args, n), "difftime"):
            # (R 4.5.3 labels a Date axis with calendar dates, and its plot method for difftime isn't fitted)
            raise NotSupported("plot() of dates or time differences")
    xs, ys, has_y, columns = _xy(sess, call, args, "plot", "plot.xy(xy, type, ...)", frames)
    sig = _plot_sig()
    xlab, ylab = _string1(_arg(args, "xlab"), "plot(xlab =)"), _string1(_arg(args, "ylab"), "plot(ylab =)")
    if columns and (xlab is None or ylab is None):
        # (a matrix's columns are labelled by its first two column names, or as x[,1] and x[,2] without them:
        #  ?xy.coords, and xy.coords run as a black box)
        names = dimnames(_arg(args, "x"))[1]
        if names is None:
            e = _label(call, "x", sig)
            names = [e + "[,1]", e + "[,2]"]
        else:
            names = names.data[:2]
        if (xlab is None and names[0] is None) or (ylab is None and names[1] is None):
            raise NotSupported("plot() of a matrix with an NA column name")
        xlab = names[0] if xlab is None else xlab
        ylab = names[1] if ylab is None else ylab
    if xlab is None:
        xlab = _label(call, "x", sig) if has_y else "Index"
    if ylab is None:
        ylab = _label(call, "y" if has_y else "x", sig)
    pairs = [(x, y) for x, y in zip(xs, ys)]
    usr = (_window(_lim(_arg(args, "xlim"), "plot(xlim =)", "x"), xs, "x") +
           _window(_lim(_arg(args, "ylim"), "plot(ylim =)", "y"), ys, "y"))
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
    page = _page(sess)
    _check_dots(args, ("x", "y", "type"), fn)
    xs, ys, _, _ = _xy(sess, call, args, fn, "plot.xy(xy.coords(x, y), type = type, ...)", frames)
    t = _type(args, default_type, fn, "plot.xy(xy.coords(x, y), type = type, ...)", frames)
    style = _style(args, fn, "plot.xy(xy.coords(x, y), type = type, ...)", frames)
    _check_marker_lwd(style, t, fn)
    if page is None:
        raise _error("plot.new has not been called yet", "plot.xy(xy.coords(x, y), type = type, ...)", frames)
    if t != "n":
        page.items.append(("xy", list(zip(xs, ys)), t, style))
        sess.graphics_shown = False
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
    page = _page(sess)
    if page is None:
        raise _error("plot.new has not been called yet", where, frames)
    for line in lines:
        if line[0] == "ab" and not all(e is not None and e == e and abs(e) != math.inf for e in line[1:]):
            raise _error("'a' and 'b' must be finite", where, frames)
    lines = [line for line in lines if line[0] == "ab" or (line[1] == line[1] and abs(line[1]) != math.inf)]
    for line in lines:
        page.items.append(("line", line, style))
    if lines:
        sess.graphics_shown = False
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

def _ticks(lo, hi):
    """The axis ticks inside [lo, hi], as R's graphics engine chooses them."""
    # (a stand-in until Rill's pretty() lands, with the graphics engine's settings ?pretty documents)
    eps = (hi - lo) * 1e-10
    return [t for t in _graphics.nice_ticks(lo, hi)[0] if lo - eps <= t <= hi + eps]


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

    def __init__(self, page):
        self.svg, self.text = _render(page)

    def _repr_mimebundle_(self, include=None, exclude=None):
        return {"image/svg+xml": self.svg, "text/plain": self.text}

    def __repr__(self):
        return self.text


def _render(page):
    G = _graphics
    x0, x1, y0, y1 = page.usr
    prims = []
    for item in page.items:
        if item[-1]["col"] == _BACKGROUND:
            # (in the background colour: invisible, so the page is the one without it, as R's)
            continue
        if item[0] == "xy":
            _, pairs, t, style = item
            prims.extend(_xy_prims(G, pairs, t, style, page.usr))
        else:
            _, line, style = item
            prims.append(_line_prim(G, line, style, page.usr))
    if page.bare:
        opts = dict(xlabel="", ylabel="", xmin=x0, xmax=x1, ymin=y0, ymax=y1, frame=False, legend=False,
                    xticks=[], xticklabels=[], yticks=[], yticklabels=[], margins=0)
    else:
        xt, yt = _ticks(x0, x1), _ticks(y0, y1)
        opts = dict(xlabel=page.xlab, ylabel=page.ylab, xmin=x0, xmax=x1, ymin=y0, ymax=y1, frame=True,
                    legend=False, xticks=xt, xticklabels=_tick_labels(xt), yticks=yt, yticklabels=_tick_labels(yt),
                    margins=0)
    if page.main is not None and not page.bare:
        opts["title"] = page.main
    # (R's titles and labels are plain text: "$x$" keeps its dollars)
    opts["markup"] = _Literal()
    panel = G.Panel(prims, **opts)
    svg = G.render_svg([(panel, (0, 0, 1, 1))], _SIZE, _SIZE)
    return svg, G.describe_svg(svg)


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


ENTRIES = {"plot": plot, "points": points, "lines": lines, "abline": abline}
