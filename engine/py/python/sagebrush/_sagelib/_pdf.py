"""Single-page vector PDF for the SVG vocabulary of _graphics.render_svg,
and the bars of an SVG's labels."""

import math
import re
from xml.etree.ElementTree import fromstring

from _graphics import CSS_COLORS, _BASELINES, unshift_text


def _num(v):
    # PDF numbers cannot use exponential notation.
    v = float(v)
    if not math.isfinite(v):
        raise ValueError("non-finite PDF coordinate")
    return ("%.6f" % v).rstrip("0").rstrip(".")


def _nums(*values):
    return " ".join(map(_num, values))


def _rect(e):
    return _nums(*(e.get(k, 0) for k in ("x", "y", "width", "height"))) + " re"


def _circle(e):
    # Four cubic arcs, each tangent at both ends.
    x, y, r = (float(e.get(k)) for k in ("cx", "cy", "r"))
    k = 0.55228475 * r
    return "\n".join([_nums(x + r, y) + " m",
                      _nums(x + r, y + k, x + k, y + r, x, y + r) + " c",
                      _nums(x - k, y + r, x - r, y + k, x - r, y) + " c",
                      _nums(x - r, y - k, x - k, y - r, x, y - r) + " c",
                      _nums(x + k, y - r, x + r, y - k, x + r, y) + " c h"])


def _path(d):
    # _graphics emits an explicit command for every segment.
    x = y = 0
    out = []
    for part in re.finditer(r"([a-zA-Z])([^a-zA-Z]*)", d):
        op, args = part.groups()
        if op in "Zz":
            out.append("h")
            continue
        if op in "ML":
            x, y = args.split()
        elif op == "C":
            *bend, x, y = args.split()
            out.append(_nums(*bend, x, y) + " c")
            continue
        elif op in "Hh":
            x = args if op == "H" else float(x) + float(args)
        elif op in "Vv":
            y = args if op == "V" else float(y) + float(args)
        else:
            raise NotImplementedError("PDF: unsupported SVG path command " + op)
        out.append(_nums(x, y) + (" m" if op == "M" else " l"))
    return "\n".join(out)


# The standard Symbol font's Greek letters and common math signs. (Its f is
# the upright phi with a bar through it, TeX's \phi, and its j \varphi.)
_SYMBOL = dict(zip("ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖαβχδεϕγηιφκλμνοπθρστυϖωξψζ",
                   "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"))
_SYMBOL.update({"∞": "\xa5", "≤": "\xa3", "≥": "\xb3", "≠": "\xb9", "√": "\xd6",
                "∑": "\xe5", "∫": "\xf2", "→": "\xae", "≈": "\xbb"})


# What a reader copies or finds for the Symbol font's characters: \epsilon
# for the element sign that draws it, and each phi for its own shape.
_TO_UNICODE = ("""/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /Adobe-Identity-UCS def
/CMapType 2 def
1 begincodespacerange
<00> <FF>
endcodespacerange
%d beginbfchar
%s
endbfchar
endcmap
CMapName currentdict /CMap defineresource pop
end
end
""" % (len(_SYMBOL) + 1, "\n".join("<%02X> <%04X>" % (ord(code), ord(c)) for c, code in [("ϵ", "\xce"), *_SYMBOL.items()]))).encode()

# The two fonts' glyph widths in thousandths of an em, from Adobe's published
# metrics (Helvetica's other characters here are 556 wide, Symbol's 549).
_WIDTH = {"F": {}, "S": {}}
for _face, _w, _chars in (
        ("F", 191, "'"), ("F", 222, "ijl"), ("F", 260, "|\xa6"), ("F", 278, " !,./:;I[\\]ft\xb7\xcc\xcd\xce\xcf\xec\xed\xee\xef"),
        ("F", 333, "()-`r\xa1\xa8\xad\xaf\xb2\xb3\xb4\xb8\xb9"), ("F", 334, "{}"), ("F", 355, '"'), ("F", 365, "\xba"),
        ("F", 370, "\xaa"), ("F", 389, "*"), ("F", 400, "\xb0"), ("F", 469, "^"), ("F", 500, "Jcksvxyz\xe7\xfd\xff"),
        ("F", 537, "\xb6"), ("F", 584, "+<=>~\xac\xb1\xd7\xf7"), ("F", 611, "FTZ\xbf\xdf\xf8"),
        ("F", 667, "&ABEKPSVXY\xc0\xc1\xc2\xc3\xc4\xc5\xc8\xc9\xca\xcb\xdd\xde"),
        ("F", 722, "CDHNRUw\xc7\xd0\xd1\xd9\xda\xdb\xdc"), ("F", 737, "\xa9\xae"), ("F", 778, "GOQ\xd2\xd3\xd4\xd5\xd6\xd8"),
        ("F", 833, "Mm"), ("F", 834, "\xbc\xbd\xbe"), ("F", 889, "%\xe6"), ("F", 944, "W"), ("F", 1000, "\xc6"), ("F", 1015, "@"),
        ("S", 274, "\xf2"), ("S", 329, "i"), ("S", 333, "I"), ("S", 411, "g"), ("S", 439, "Vet"), ("S", 493, "x"),
        ("S", 494, "dz"), ("S", 521, "fnq"), ("S", 556, "R"), ("S", 576, "mu"), ("S", 592, "S"), ("S", 603, "Ghjs"),
        ("S", 611, "ETZ"), ("S", 612, "D"), ("S", 631, "Ja"), ("S", 645, "X"), ("S", 667, "B"), ("S", 686, "Lwy"),
        ("S", 690, "U"), ("S", 713, "v\xa5\xe5"), ("S", 722, "ACHKNO"), ("S", 741, "Q"), ("S", 763, "F"),
        ("S", 768, "PW"), ("S", 795, "Y"), ("S", 889, "M"), ("S", 987, "\xae")):
    _WIDTH[_face].update(dict.fromkeys(_chars, _w))


def _show(s, size):
    """The operators that show s at a font size, and its width."""
    out = []
    font = None
    width = 0
    for c in s.replace("\u200b", "").replace("−", "-"):
        if c == "ϵ":
            # TeX's \epsilon, which Symbol lacks (its e is \varepsilon): the
            # element sign made as narrow as a letter (see _TO_UNICODE).
            out.append("%s/S %s Tf 65 Tz (\xce) Tj 100 Tz " % (
                ") Tj " if font else "", _num(size)))
            font = None
            width += 0.65 * 713
            continue
        face = "S" if c in _SYMBOL else "F"
        if face != font:
            if font:
                out.append(") Tj ")
            out.append("/%s %s Tf (" % (face, _num(size)))
            font = face
        if c.isspace():
            c = " "
        elif face == "S":
            c = _SYMBOL[c]
        elif ord(c) > 255:
            raise NotImplementedError("PDF: unsupported glyph %r; use .svg" % c)
        width += _WIDTH[face].get(c, 556 if face == "F" else 549)
        out.append("\\" + c if c in "\\()" else c)
    if font:
        out.append(") Tj")
    return "".join(out), width * size / 1000


# The characters no taller than an x; the others are taken as a capital's height.
_LOW = frozenset("acegmnopqrsuvwxyzαγεϵηικμνπρςστυχωϖ−-=~·≈∞→,.:;_")


# Those taller than a capital (an integral sign, as in the PDF's Symbol font).
_TALL = {**dict.fromkeys("√⟨⟩⌈⌉⌊⌋∣∥ℏλ¯", 0.8), **dict.fromkeys("∫∮∬∭", 0.93)}


def _height(s):
    """How high above their baseline the letters of s reach, in em."""
    if not s.isascii():
        from unicodedata import normalize
        s = normalize("NFD", s)
    high = letter = 0
    for c in s:
        if "\u0300" <= c <= "\u0315" or "\u20d0" <= c <= "\u20dc":  # (an accent, on the letter before it)
            letter += 0.31 if letter < 0.6 else 0.24
        elif not (c.isspace() or c == "\u200b"):
            letter = 0.52 if c in _LOW else _TALL.get(c, 0.9 if "\u2e80" <= c < "\U0001d400" or c > "\U0001d7ff" else 0.73)
        high = max(high, letter)
    return high


class _Layout:
    """A text element's layout: its pieces, its width, how high it reaches, and
    the marks over its letters (\\bar, \\hat): each a shape, its foot's middle
    from the text's origin, and its scale across and up. A mark wider than its
    letters takes room beside them, so that it meets no neighbour. places has,
    for each tspan with a mark, in their order, where its letters start and
    where what follows it does. show(s, em, face) is one piece, its width and
    how far its letters lean at their middle, for each em of their height; face
    its (font-weight, font-family, font-style); skip(em, x) is a piece that
    moves on by x. loose(s) is by how much, in em, s may be wider than show
    says: a place is that much further on, so that it is past what's before it."""

    def __init__(self, e, size, show, skip=lambda em, x: "", loose=lambda s: 0):
        self.out, self.marks, self.places = [], [], []
        self.show, self.skip, self.loose = show, skip, loose
        self.width = self.rise = self.lean = self.slack = 0  # (slack: loose's, since the last place)
        self.top = -math.inf
        self.first = None  # where the letters of the span at hand start, and end: the room beside them left out
        self.last = 0
        self.span(e, size, ("", "", ""))

    def put(self, text, em, face):
        ops, w, slant = self.show(text, em, face)
        self.out.append(ops)
        self.slack += self.loose(text) * em
        if w:
            if self.first is None:
                self.first = self.width
            self.width += w
            self.last = self.width
        high = _height(text) * em
        if high:
            self.top = max(self.top, self.rise + high)
            self.lean = slant

    def take_slack(self):
        self.width += self.slack
        self.slack = 0

    def span(self, node, em, face):
        shape = node.get("data-over")
        if shape:
            self.take_slack()
        begin, piece, mark, place = self.width, len(self.out), len(self.marks), len(self.places)
        above, self.top, before, self.first = self.top, -math.inf, self.first, None
        if shape:
            self.places.append([begin, begin])
        face = tuple(node.get(k, v) for k, v in zip(("font-weight", "font-family", "font-style"), face))
        # _graphics uses relative tspan sizes and shifts for scripts.
        if node.text:
            self.put(node.text, em, face)
        for child in node:
            fs = child.get("font-size")
            scale = float(fs[:-1]) / 100 if fs else 1
            dy = float(child.get("dy", "0em")[:-2]) * scale * em
            if dy:
                self.rise -= dy
                self.out.append("%s Ts" % _num(self.rise))
            self.span(child, em * scale, face)
            if child.tail:
                self.put(child.tail, em, face)
        if shape:
            if self.first is not None and self.top > -math.inf:
                self.over(shape, node.get("data-wide"), em, begin, piece, mark, place)
            self.take_slack()
            self.places[place][1] = self.width
        self.top = max(self.top, above)
        if before is not None:
            self.first = before

    def over(self, shape, wide, em, begin, piece, mark, place):
        # over all of the span's letters, above the tallest, a mark over that
        # included: in the middle where they lean to, or as wide as they are
        points = [(float(a), float(b)) for a, b in _POINT.findall(shape)]
        left, right = min(p[0] for p in points), max(p[0] for p in points)
        scale = em / 1000
        across = max(scale, (self.last - self.first) / 2 / right) if wide else scale
        middle = (self.first + self.last) / 2 + (0 if wide else self.lean * (self.top - self.rise))
        self.marks.append((shape, middle, -self.top - 0.09 * em, across, scale))
        self.top += 0.09 * em - scale * min(p[1] for p in points)
        # (the room it takes beyond them, 0.03 em more on either side)
        room = max(0, begin - (middle + left * across - 0.03 * em))
        if room:
            self.out.insert(piece, self.skip(em, room))
            self.marks[mark:] = [(m[0], m[1] + room, *m[2:]) for m in self.marks[mark:]]
            for at in self.places[place:]:
                at[0] += room
                at[1] += room
            self.first += room
            self.last += room
            self.width += room
            middle += room
        room = max(0, middle + right * across + 0.03 * em - self.width)
        if room:
            self.out.append(self.skip(em, room))
            self.width += room


_POINT = re.compile(r"(-?\d+) (-?\d+)")


def _marks(marks, x, y):
    """A _Layout's marks over a text that starts at (x, y), as one path."""
    return "".join(_POINT.sub(lambda p: "%s %s" % (_num(x + dx + float(p[1]) * sx), _num(y + dy + float(p[2]) * sy)), shape)
                   for shape, dx, dy, sx, sy in marks)


def _origin(e, size, width, shift):
    """Where a text element's first letter starts: its x and baseline."""
    return (float(e.get("x")) - {"middle": 0.5, "end": 1}.get(e.get("text-anchor"), 0) * width,
            float(e.get("y")) + shift.get(e.get("dominant-baseline"), 0) * size)


def _text(e, size):
    t = _Layout(e, size, lambda s, em, face: (*_show(s, em), 0), lambda em, x: "/F %s Tf [%s] TJ" % (_num(em), _num(-1000 * x / em)))
    x, y = _origin(e, size, t.width, {"central": 0.35, "middle": 0.35, "hanging": 0.8})
    # Undo the page's y reflection for the glyphs.
    return "BT 1 0 0 -1 %s Tm %s ET" % (_nums(x, y), " ".join(t.out)) + (
        "\n%s\nf" % _path(_marks(t.marks, x, y)) if t.marks else "")


# Arial's widths in thousandths of an em (Liberation Sans's, made to be the
# same), where they are not _WIDTH["F"]'s or 556: the small Greek letters
# slanted, as formulas have them; then the bold face's.
_ARIAL = {}
_ARIAL_BOLD = {}
for _face, _w, _chars in (
        (_ARIAL, 0, "\u200b"), (_ARIAL, 188, "\u2032"), (_ARIAL, 200, "\u2009"), (_ARIAL, 222, "ι"), (_ARIAL, 250, "\u2005"),
        (_ARIAL, 274, "∫"), (_ARIAL, 278, "\xa0Ι"), (_ARIAL, 333, "\u2004"), (_ARIAL, 374, "τ"), (_ARIAL, 440, "εϵ"),
        (_ARIAL, 447, "ξ"), (_ARIAL, 463, "ζ"), (_ARIAL, 486, "ς"), (_ARIAL, 494, "λ∂"), (_ARIAL, 500, "γκν"),
        (_ARIAL, 548, "θχμυϑ≤≥≠√≈"), (_ARIAL, 571, "αβρ"), (_ARIAL, 584, "−≡"), (_ARIAL, 603, "σ"), (_ARIAL, 611, "ΖΤ"),
        (_ARIAL, 618, "Σ"), (_ARIAL, 650, "Ξφ"), (_ARIAL, 667, "ΑΒΔΕΚΛΡΥΧπ"), (_ARIAL, 717, "∑∞∩"), (_ARIAL, 725, "ΗΝΠψℝℤ∈⊂∪"),
        (_ARIAL, 748, "Ω"), (_ARIAL, 779, "ΘΟωϖ"), (_ARIAL, 798, "Φ"), (_ARIAL, 834, "ΜΨ"), (_ARIAL, 1000, "→←…⋯⋮⋱\u2003"),
        # (those Arial lacks, as DejaVu Sans's; the other signs of these blocks are 838)
        (_ARIAL, 390, "⟨⟩⌈⌉⌊⌋"), (_ARIAL, 500, "∣∤∥"), (_ARIAL, 521, "∮⊧⊺"), (_ARIAL, 634, "ℏ∀∁∃∄∖∘⋄⋆∴∵"), (_ARIAL, 669, "∇∅ℵ"),
        (_ARIAL, 714, "∝"), (_ARIAL, 732, "∧∨⊎⊓⊔⊻⊼"), (_ARIAL, 789, "∬∯ℜ⋀⋁⋂⋃"), (_ARIAL, 871, "∉∋⊢⊣⊤⊥"), (_ARIAL, 1047, "∭≪≫"),
        (_ARIAL, 1434, "⟵⟶⟷⟸⟹⟺⟼"),
        (_ARIAL_BOLD, 238, "'"), (_ARIAL_BOLD, 278, " ,./I\\ijl"), (_ARIAL_BOLD, 280, "|"), (_ARIAL_BOLD, 333, "!()-:;[]`ft"),
        (_ARIAL_BOLD, 389, "*r{}"), (_ARIAL_BOLD, 409, "τ"), (_ARIAL_BOLD, 450, "ξ"), (_ARIAL_BOLD, 474, '"'),
        (_ARIAL_BOLD, 479, "εϵ"), (_ARIAL_BOLD, 492, "ζ"), (_ARIAL_BOLD, 500, "z"), (_ARIAL_BOLD, 532, "ς"),
        (_ARIAL_BOLD, 556, "Jacekvsxyγλνθ"), (_ARIAL_BOLD, 584, "^"), (_ARIAL_BOLD, 566, "κ"), (_ARIAL_BOLD, 578, "χ"),
        (_ARIAL_BOLD, 591, "υϑ"), (_ARIAL_BOLD, 604, "Γδμρ"), (_ARIAL_BOLD, 611, "?FLTZbdghnopquηο"), (_ARIAL_BOLD, 621, "αβ"),
        (_ARIAL_BOLD, 664, "σ"), (_ARIAL_BOLD, 667, "EPSVXY"), (_ARIAL_BOLD, 704, "φ"), (_ARIAL_BOLD, 712, "π"),
        (_ARIAL_BOLD, 722, "&ABCDHKNRUΑΒΔ"), (_ARIAL_BOLD, 757, "ϕ"), (_ARIAL_BOLD, 773, "ψ"), (_ARIAL_BOLD, 778, "GOQw"),
        (_ARIAL_BOLD, 802, "Ω"), (_ARIAL_BOLD, 815, "ΦΨ"), (_ARIAL_BOLD, 834, "ωϖ"), (_ARIAL_BOLD, 889, "m"), (_ARIAL_BOLD, 975, "@")):
    _face.update(dict.fromkeys(_chars, _w))


def _measure(s, em, face):
    """_Layout's show for a label drawn in Arial: only sizes, no pieces."""
    weight, family, style = face
    bold = weight == "bold" or weight.isdigit() and int(weight) >= 600

    def one(c):
        if family == "monospace" and c != "\u200b":
            return 600
        if bold and c in _ARIAL_BOLD:
            return _ARIAL_BOLD[c]
        if "\u0300" <= c <= "\u036f" or "\u20d0" <= c <= "\u20ff":
            return 0  # (an accent on the letter before it)
        if "\u2e80" <= c < "\U0001d400" or c > "\U0001d7ff":
            return 1000  # (CJK and emoji; between them are the mathematical alphabets)
        return _ARIAL.get(c, _WIDTH["F"].get(c, 838 if "\u2190" <= c < "\u2b00" else 556))
    return "", sum(map(one, s)) * em / 1000, 0.106 if style == "italic" else 0


def _loose(s):
    """By how much, in em, s may be wider than _measure says. Letters are as
    wide in each font like Helvetica, but many signs are not: a sum is 0.72 em
    wide in Arial and 1 in Nimbus Sans, which Linux has for Helvetica."""
    return sum(max(0, (780 if c < "\u2190" else 722 if c in "∣∥" else 1000) - 1000 * _measure(c, 1, ("", "", ""))[1])
               for c in s if "\u2100" <= c < "\u2c00" and c not in "ℏ←↑→↓−√∂∞∫≈≠≡≤≥⋯⟨⟩⌈⌉⌊⌋") / 1000


def draw_marks(svg):
    """SVG drawing with the marks over its labels' letters (\\bar, \\hat) as
    shapes, as Sage's are: a renderer draws neither every text-decoration nor
    every combining character where it belongs. Such a label names the font
    they are measured in."""
    sizes = [11.0]  # (the groups' around it, whose font size a label without its own has)

    def label(m):
        text = m.group()
        if text == "</g>":
            sizes.pop()
        elif text.startswith("<g"):
            fs = re.search(r' font-size="([^"]*)"', text)
            if not text.endswith("/>"):
                sizes.append(float(fs.group(1)) if fs else sizes[-1])
        if ' data-over="' not in text:
            return text
        e = fromstring(text)
        size = float(e.get("font-size", sizes[-1]))
        t = _Layout(e, size, _measure, loose=_loose)
        x, y = _origin(e, size, t.width, {k: float(v[:-2]) for k, v in _BASELINES.items()})
        # Painted and turned as the label is. (The PNG and PDF writers skip
        # these shapes and draw the marks over their own fonts' letters.)
        tag, body = text[:text.index(">")], text[text.index(">"):]
        keep = re.findall(r' (?:transform|fill|fill-opacity|opacity|clip-path|style|class)="[^"]*"', tag)
        if e.get("font-family") is None:
            tag = tag.replace("<text", '<text font-family="Helvetica, Arial, Liberation Sans, sans-serif"', 1)
        # Letters with a mark, and what follows them, have their own x: they
        # are under it whatever the widths of the letters before them.
        # (_graphics.unshift_text undoes this.)
        tag = re.sub(r' (?:x|text-anchor)="[^"]*"', "", tag) + ' x="%s" text-anchor="start" data-x="%s" data-anchor="%s"' % (
            _num(x), e.get("x"), e.get("text-anchor", "start"))
        places, ends = iter(t.places), []

        def place(m):
            if m.group() == "</tspan>":
                end = ends.pop()
                return m.group() if end is None else '</tspan><tspan x="%s">\u200b</tspan>' % _num(x + end)
            at = next(places) if " data-over=" in m.group() else None
            ends.append(at and at[1])
            return m.group() if at is None else '<tspan x="%s"%s' % (_num(x + at[0]), m.group()[6:])
        body = re.sub(r"<tspan[^>]*>|</tspan>", place, body)
        return '%s%s<path data-drawn="1" d="%s"%s/>' % (tag, body, _marks(t.marks, x, y), "".join(keep))
    return re.sub(r"<g\b[^>]*>|</g>|<text\b[^>]*>.*?</text>", label, svg, flags=re.S)


def label_top(label, size):
    """How high above its baseline a label (SVG tspans) reaches, its marks included."""
    return max(_Layout(fromstring("<text>%s</text>" % label), size, _measure).top, 0)


def _paint(color):
    """A CSS color's (r, g, b) in [0, 1] and its own alpha."""
    c = color.strip().lower()
    if c == "currentcolor":
        return (0, 0, 0), 1
    c = CSS_COLORS.get(c, c)
    if re.fullmatch("#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})", c):
        h = c[1:] if len(c) > 5 else "".join(d * 2 for d in c[1:])
        v = [int(h[i:i + 2], 16) / 255 for i in range(0, len(h), 2)]
        return tuple(v[:3]), v[3] if len(v) == 4 else 1
    m = re.fullmatch(r"rgba?\(([^()]*)\)", c)
    if m:
        try:
            v = [float(t) for t in m.group(1).split(",")]
        except ValueError:
            v = []
        if len(v) in (3, 4):
            v = [min(max(t / 255, 0), 1) for t in v[:3]] + [min(max(t, 0), 1) for t in v[3:]]
            return tuple(v[:3]), v[3] if len(v) == 4 else 1
    raise NotImplementedError("PDF: unsupported color %r; use .svg" % color)


# The properties an SVG group hands down to its shapes, unless they set their
# own. (opacity isn't one: it multiplies.)
_INHERITED = {"font-size": "11", "fill": "black", "stroke": "none", "fill-opacity": "1", "stroke-opacity": "1",
              "stroke-width": "1", "stroke-linecap": "butt", "stroke-linejoin": "miter", "stroke-dasharray": "none",
              "fill-rule": "nonzero"}


def _drawing(svg, transparent):
    out, clips, states = [], {}, {}
    if not transparent:
        out.append("q 1 g 0 0 %s re f Q" % _nums(svg.get("width"), svg.get("height")))

    def draw(e, inherited, alpha):
        tag = e.tag.rsplit("}", 1)[-1]
        if tag == "title" or e.get("data-drawn"):
            return
        if tag == "clipPath":
            clips["url(#%s)" % e.get("id")] = _rect(e[0])
            return
        out.append("q")
        if e.get("clip-path"):
            out.append(clips[e.get("clip-path")] + " W n")
        transform = e.get("transform")
        if transform:
            if not transform.startswith("rotate("):
                raise NotImplementedError("PDF: unsupported SVG transform " + transform)
            angle, x, y = map(float, transform[7:-1].split())
            a = math.radians(angle)
            c, s = math.cos(a), math.sin(a)
            out.append(_nums(c, s, -s, c, x - c * x + s * y, y - s * x - c * y) + " cm")
        style = {k: e.get(k, v) for k, v in inherited.items()}
        alpha *= float(e.get("opacity", 1))
        if tag in ("svg", "g"):
            for child in e:
                draw(child, style, alpha)
        else:
            fill, stroke = style["fill"], style["stroke"]
            if "var(--sb-legend-bg" in e.get("style", ""):
                fill = "white"
            if float(style["stroke-width"]) == 0:
                stroke = "none"  # (SVG draws no such line; a PDF's 0 width is the thinnest one)
            opacity = [alpha * float(style["fill-opacity"]), alpha * float(style["stroke-opacity"])]
            for i, (color, op) in enumerate(((fill, "rg"), (stroke, "RG"))):
                if color != "none":
                    rgb, own = _paint(color)
                    opacity[i] *= own
                    out.append(_nums(*rgb) + " " + op)
            opacity = tuple(opacity)
            if opacity != (1, 1):
                out.append("/A%d gs" % states.setdefault(opacity, len(states)))
            if stroke != "none":
                out.append(_num(style["stroke-width"]) + " w")
                if style["stroke-linecap"] == "round":
                    out.append("1 J")
                if style["stroke-linejoin"] == "round":
                    out.append("1 j")
                if style["stroke-dasharray"] != "none":
                    out.append("[%s] 0 d" % _nums(*style["stroke-dasharray"].replace(",", " ").split()))
            if tag == "text":
                out.append(_text(e, float(style["font-size"])))
            else:
                if tag == "rect":
                    out.append(_rect(e))
                elif tag == "circle":
                    out.append(_circle(e))
                elif tag == "path":
                    out.append(_path(e.get("d")))
                else:
                    raise NotImplementedError("PDF: unsupported SVG element %s; use .svg" % tag)
                if fill == "none":
                    out.append("S" if stroke != "none" else "n")
                else:
                    paint = "B" if stroke != "none" else "f"
                    out.append(paint + ("*" if style["fill-rule"] == "evenodd" else ""))
        out.append("Q")

    draw(svg, _INHERITED, 1)
    ext_gstate = " ".join("/A%d << /ca %s /CA %s >>" % (i, _num(f), _num(s)) for (f, s), i in states.items())
    return "\n".join(out), ext_gstate


def figure_pdf(svg, transparent=False):
    """Render a figure at 100 SVG units per inch and 72 PDF points per inch."""
    root = fromstring(unshift_text(svg))
    w, h = (float(root.get(k)) * 0.72 for k in ("width", "height"))
    if w <= 0 or h <= 0:
        raise ValueError("PDF needs a positive figure size")
    drawing, states = _drawing(root, transparent)
    content = ("0.72 0 0 -0.72 0 %s cm\n%s\n" % (_num(h), drawing)).encode("latin-1")
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
        ("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %s] /Contents 4 0 R "
         "/Resources << /Font << /F 5 0 R /S 6 0 R >> /ExtGState << %s >> >> >>" % (_nums(w, h), states)).encode(),
        ("<< /Length %d >>\nstream\n" % len(content)).encode() + content + b"endstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Symbol /ToUnicode 7 0 R >>",
        ("<< /Length %d >>\nstream\n" % len(_TO_UNICODE)).encode() + _TO_UNICODE + b"endstream",
    ]
    data = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    entries = ["0000000000 65535 f \n"]
    for i, obj in enumerate(objects, 1):
        entries.append("%010d 00000 n \n" % len(data))
        data.extend(("%d 0 obj\n" % i).encode() + obj + b"\nendobj\n")
    data.extend(("xref\n0 %d\n%strailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" %
                 (len(entries), "".join(entries), len(entries), len(data))).encode())
    return bytes(data)
