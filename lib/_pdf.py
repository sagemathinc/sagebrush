"""Single-page vector PDF for the SVG vocabulary of _graphics.render_svg."""

import math
import re
from xml.etree.ElementTree import fromstring

from _graphics import CSS_COLORS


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
        elif op in "Hh":
            x = args if op == "H" else float(x) + float(args)
        elif op in "Vv":
            y = args if op == "V" else float(y) + float(args)
        else:
            raise NotImplementedError("PDF: unsupported SVG path command " + op)
        out.append(_nums(x, y) + (" m" if op == "M" else " l"))
    return "\n".join(out)


# The standard Symbol font's Greek letters and common math signs.
_SYMBOL = dict(zip("ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖαβχδεφγηιϕκλμνοπθρστυϖωξψζ",
                   "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"))
_SYMBOL.update({"∞": "\xa5", "≤": "\xa3", "≥": "\xb3", "≠": "\xb9", "√": "\xd6",
                "∑": "\xe5", "∫": "\xf2", "→": "\xae", "≈": "\xbb", "ϵ": "e"})


def _show(s, size):
    out = []
    font = None
    for c in s.replace("\u200b", "").replace("−", "-"):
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
        out.append("\\" + c if c in "\\()" else c)
    if font:
        out.append(") Tj")
    return "".join(out)


def _text(e, size):
    # Undo the page's y reflection for the glyphs. Estimate width at 0.6 em
    # per character, as for the labels' margins in _graphics.
    x, y = float(e.get("x")), float(e.get("y"))
    width = 0.6 * size * len("".join(e.itertext()).replace("\u200b", ""))
    x -= {"middle": 0.5, "end": 1}.get(e.get("text-anchor"), 0) * width
    y += {"central": 0.35, "middle": 0.35, "hanging": 0.8}.get(e.get("dominant-baseline"), 0) * size
    out = ["BT 1 0 0 -1 %s Tm" % _nums(x, y)]

    rise = 0

    def span(node, em):
        nonlocal rise
        # _graphics uses relative tspan sizes and shifts for scripts.
        if node.text:
            out.append(_show(node.text, em))
        for child in node:
            fs = child.get("font-size")
            scale = float(fs[:-1]) / 100 if fs else 1
            dy = float(child.get("dy", "0em")[:-2]) * scale * em
            if dy:
                rise -= dy
                out.append("%s Ts" % _num(rise))
            span(child, em * scale)
            if child.tail:
                out.append(_show(child.tail, em))

    span(e, size)
    return " ".join(out) + " ET"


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
        if tag == "title":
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
    root = fromstring(svg)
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
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Symbol >>",
    ]
    data = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    entries = ["0000000000 65535 f \n"]
    for i, obj in enumerate(objects, 1):
        entries.append("%010d 00000 n \n" % len(data))
        data.extend(("%d 0 obj\n" % i).encode() + obj + b"\nendobj\n")
    data.extend(("xref\n0 %d\n%strailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" %
                 (len(entries), "".join(entries), len(entries), len(data))).encode())
    return bytes(data)
