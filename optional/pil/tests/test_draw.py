# PIL.ImageDraw and PIL.ImageFont's bitmap font: points, lines (widths), rectangles, ellipses, circles,
# polygons, bitmaps and text in each mode, inks, Draw(im, "RGBA") blending, coordinates, and the errors.
# Text is drawn with ImageFont.load_default_imagefont() (Pillow's own default is a TrueType font: the
# package's known.json). test_draw.out is Pillow 12.3.0's output:
#     python3 -I -c 'import runpy, sys; sys.path.insert(0, "."); runpy.run_path("test_draw.py", run_name="__main__")' > test_draw.out
import random
import zlib

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from _imgs import arr, case

FONT = ImageFont.load_default_imagefont()


def px(im):
    # (every pixel as getpixel reads it, and tobytes: a mode 1 image's raw values too)
    w, h = im.size
    vals = [im.getpixel((x, y)) for y in range(h) for x in range(w)]
    return "%s %s crc=%08x bytes=%08x head=%s" % (im.mode, im.size, zlib.crc32(repr(vals).encode()) & 0xFFFFFFFF,
                                                   zlib.crc32(im.tobytes()) & 0xFFFFFFFF, vals[:3])


def draw(label, mode, size, fn, bg=0, dmode=None):
    im = Image.new(mode, size, bg)
    try:
        d = ImageDraw.Draw(im, dmode)
        fn(d)
    except Exception as e:
        print("%s: !! %s: %s | %s" % (label, type(e).__name__, e, px(im)))
        return im
    print("%s: %s" % (label, px(im)))
    return im


# the issue's example
img = Image.new("RGB", (200, 120), "white")
d = ImageDraw.Draw(img)
d.rectangle([10, 10, 90, 60], outline="black", fill="lightblue")
d.ellipse([110, 20, 180, 90], outline="red", width=3)
d.line([(0, 110), (200, 110)], fill="green", width=2)
d.text((15, 70), "label", fill="black", font=FONT)
print("example", img.getpixel((50, 30)), img.getpixel((145, 55)), img.getpixel((110, 55)), px(img))

MODES = [("RGB", "white"), ("RGBA", (0, 0, 0, 0)), ("L", 40), ("LA", (40, 200)), ("1", 0), ("I;16", 300)]
for mode, bg in MODES:
    draw("%s default ink" % mode, mode, (12, 9), lambda d: (d.point([(1, 1), (3, 4)]), d.line([0, 8, 11, 0])), bg)
    draw("%s rect" % mode, mode, (30, 20), lambda d: d.rectangle((2, 3, 20, 15), fill="red", outline="blue", width=2), bg)
    draw("%s ellipse" % mode, mode, (40, 30), lambda d: (d.ellipse((1, 1, 30, 22), fill=7, outline=200, width=3),
                                                         d.ellipse((20, 5, 38, 28), outline="green")), bg)
    draw("%s polygon" % mode, mode, (30, 30), lambda d: (d.polygon([(2, 2), (25, 6), (14, 27), (3, 20)], fill=90),
                                                         d.polygon([1, 28, 28, 1, 28, 28], outline=250, width=3)), bg)
    draw("%s lines" % mode, mode, (40, 30), lambda d: (d.line([(1, 1), (38, 28), (5, 25)], fill=120, width=1),
                                                      d.line([(2, 28), (36, 3), (37, 27)], fill=60, width=5)), bg)
    draw("%s text" % mode, mode, (60, 30), lambda d: d.text((2, 3), "Ag\nxyz", fill=255, font=FONT), bg)

# inks
for ink in ["red", "#0f0", "hsl(240, 100%, 50%)", (1, 2, 3), (1, 2, 3, 4), 0x11223344, -1, 300, (5,), "nocolor",
            (1, 2), 1.5, [1, 2, 3]]:
    draw("RGB ink %r" % (ink,), "RGB", (4, 3), lambda d: d.rectangle((0, 0, 3, 2), fill=ink))
for ink in [7, (7,), 300, -3, "white", (1, 2, 3), "red"]:
    draw("L ink %r" % (ink,), "L", (4, 3), lambda d: d.rectangle((0, 0, 3, 2), fill=ink))
for ink in [(9, 8), 9, "blue", (1, 2, 3)]:
    draw("LA ink %r" % (ink,), "LA", (4, 3), lambda d: d.rectangle((0, 0, 3, 2), fill=ink))
for ink in [1, 7, 255, "white"]:
    draw("1 ink %r" % (ink,), "1", (4, 3), lambda d: d.point((1, 1), fill=ink))
for ink in [70000, 513, -1, "white"]:
    draw("I;16 ink %r" % (ink,), "I;16", (4, 3), lambda d: d.point((1, 1), fill=ink))
draw("fill attribute", "RGB", (6, 5), lambda d: (setattr(d, "fill", True), d.rectangle((1, 1, 4, 3))))
draw("outline equals fill", "RGB", (6, 5), lambda d: d.rectangle((1, 1, 4, 3), fill="red", outline="red", width=2))
draw("width 0", "RGB", (6, 5), lambda d: (d.rectangle((1, 1, 4, 3), outline="red", width=0),
                                          d.line((0, 0, 5, 4), fill="red", width=0)))

# blending: Draw(im, "RGBA") on an RGB image
for op in ["point", "line", "wide", "rect", "ellipse", "polygon", "text"]:
    def blend(d, op=op):
        ink = (200, 100, 50, 128)
        if op == "point":
            d.point([(1, 1), (2, 2)], fill=ink)
        elif op == "line":
            d.line([(0, 0), (11, 7)], fill=ink)
        elif op == "wide":
            d.line([(0, 4), (11, 2), (3, 7)], fill=ink, width=4)
        elif op == "rect":
            d.rectangle((1, 1, 9, 6), fill=ink, outline=(0, 0, 255, 60))
        elif op == "ellipse":
            d.ellipse((0, 0, 11, 7), fill=ink)
        elif op == "polygon":
            d.polygon([(0, 0), (11, 3), (2, 7), (6, 3)], fill=ink, outline=(9, 9, 9, 200), width=2)
        else:
            d.text((0, 0), "Hi", fill=ink, font=FONT)
    draw("blend %s" % op, "RGB", (12, 8), blend, (10, 20, 30), "RGBA")
draw("RGBA on RGBA", "RGBA", (6, 4), lambda d: d.rectangle((0, 0, 5, 3), fill=(200, 100, 50, 128)), (10, 20, 30, 40))
for mode, dmode in [("L", "RGB"), ("RGB", "L"), ("RGBA", "RGB"), ("RGB", "RGBX")]:
    draw("mode %s on %s" % (dmode, mode), mode, (4, 4), lambda d: d.point((0, 0)), 0, dmode)

# rectangles
for box in [(2, 2, 2, 2), (-5, -5, 3, 3), (5, 5, 30, 30), (1.7, 1.2, 8.9, 6.99), (-3.5, 2, 4, 5), [(1, 1), (7, 5)],
            [[1, 1], [7, 5]], (1, 1, 7), (5, 1, 2, 4), (1, 5, 4, 2), (1, 1, 7, 5, 9, 9), [(1, 1)], "abcd",
            [(1, 1, 1), (2, 2)], [[1, 2, 3], [4, 5]], [["a", 1], [2, 3]], 7, [(1, "x"), (2, 3)], (True, 1, 5, 4)]:
    draw("rectangle %r" % (box,), "L", (10, 8), lambda d: d.rectangle(box, fill=200, outline=90))
for w in [1, 2, 3, 4, 10, 100, -2, 2.0]:
    draw("rectangle width %r" % (w,), "L", (14, 12), lambda d: d.rectangle((1, 1, 12, 10), outline=255, width=w))

# ellipses and circles
for box in [(0, 0, 0, 0), (0, 0, 1, 1), (0, 0, 2, 2), (0, 0, 3, 7), (0, 0, 7, 3), (1, 1, 40, 2), (-10, -6, 12, 9),
            (2.6, 1.4, 15.9, 11.2), (0, 0, 20, 14), (3, 3, 3, 12), (5, 1, 2, 4)]:
    for w in [1, 2, 5]:
        draw("ellipse %r w%d" % (box, w), "L", (22, 16), lambda d: d.ellipse(box, fill=40, outline=250, width=w))
    draw("ellipse %r outline" % (box,), "L", (22, 16), lambda d: d.ellipse(box, outline=250, width=3))
for xy, r in [((10, 8), 0), ((10, 8), 1), ((10, 8), 5.5), ((0, 0), 6), ((10.5, 7.5), 4)]:
    draw("circle %r %r" % (xy, r), "L", (22, 16), lambda d: d.circle(xy, r, fill=60, outline=220, width=2))

# lines
for pts in [[(3, 3)], [(3, 3), (3, 3)], [(0, 0), (19, 0)], [(0, 0), (0, 14)], [(19, 14), (0, 0)], [(0, 14), (19, 0)],
            [(2, 3), (17, 9), (4, 13), (18, 1)], [0, 0, 19, 14], [(-5, 7), (25, 8)], [(1.9, 2.9), (15.1, 9.99)], []]:
    for w in [1, 2, 3, 4, 6, 11]:
        draw("line %r w%d" % (pts, w), "L", (20, 15), lambda d: d.line(pts, fill=255, width=w))
draw("line joint curve narrow", "L", (20, 15), lambda d: d.line([(1, 1), (10, 12), (18, 2)], fill=255, width=4,
                                                                 joint="curve"))
draw("line joint curve two points", "L", (20, 15), lambda d: d.line([(1, 1), (18, 12)], fill=255, width=9,
                                                                     joint="curve"))

# points and polygons
draw("points", "RGB", (6, 6), lambda d: d.point([0, 0, 5, 5, -1, 2, 2, 7, 3.9, 1.1], fill="red"))
draw("point one", "RGB", (6, 6), lambda d: d.point((2, 3), fill="red"))
for pts in [[(1, 1), (8, 1)], [(1, 1), (8, 8), (1, 8)], [(1, 1), (8, 1), (8, 8), (1, 8)],
            [(5, 0), (9, 4), (5, 9), (0, 4)], [(0, 0), (9, 0), (0, 9), (9, 9)], [(1, 1), (5, 1), (9, 1), (9, 6), (1, 6)],
            [(2, 2), (7, 2), (7, 7), (2, 7), (2, 2)], [(4.6, 1.2), (8.9, 8.1), (0.3, 7.7)], [(1, 1)],
            [(-3, -3), (15, 4), (4, 15)]]:
    for w in [1, 2, 4]:
        draw("polygon %r w%d" % (pts, w), "L", (10, 10), lambda d: d.polygon(pts, fill=100, outline=250, width=w))
    draw("polygon %r outline" % (pts,), "L", (10, 10), lambda d: d.polygon(pts, outline=250, width=3))

# bitmaps
mask = Image.fromarray(arr(4, 5) > 120)
for xy in [(0, 0), (3, 2), (-2, -1), (8, 6), (2.7, 1.2)]:
    draw("bitmap %r" % (xy,), "RGB", (9, 7), lambda d: d.bitmap(xy, mask, fill="red"))
draw("bitmap two coords", "RGB", (9, 7), lambda d: d.bitmap((1, 1, 2, 2), mask, fill="red"))

# text
for text in ["label", "Hello, world!", "", "a\nbc\ndef", "x\n\ny", b"bytes\nline", "été ÿ", "nul\0after",
             "€", "  spaced  "]:
    draw("text %r" % (text,), "L", (80, 40), lambda d: d.text((3, 2), text, fill=255, font=FONT))
for xy in [(0, 0), (-4, -3), (70, 30), (2.9, 1.9), (-0.5, 3)]:
    draw("text at %r" % (xy,), "L", (80, 40), lambda d: d.text(xy, "Text", fill=255, font=FONT))
for align in ["left", "center", "right", "justify", "middle"]:
    draw("text align %s" % align, "L", (80, 60), lambda d: d.text((2, 2), "a b\nlong one\nmid", fill=255, font=FONT,
                                                                   align=align))
for anchor in [None, "la", "mm", "rd", "ls", "lt", "x", "abc"]:
    draw("text anchor %r" % (anchor,), "L", (80, 60), lambda d: d.text((40, 30), "one\ntwo", fill=255, font=FONT,
                                                                        anchor=anchor))
    draw("text anchor %r one line" % (anchor,), "L", (80, 60), lambda d: d.text((40, 30), "one", fill=255, font=FONT,
                                                                                 anchor=anchor))
for spacing in [0, 1, 10, 2.5]:
    draw("text spacing %r" % (spacing,), "L", (60, 60), lambda d: d.text((1, 1), "a\nb\nc", fill=255, font=FONT,
                                                                          spacing=spacing))
draw("text stroke", "RGB", (60, 30), lambda d: d.text((2, 2), "St\nk", fill="red", font=FONT, stroke_width=2,
                                                      stroke_fill="blue"))
draw("text stroke same ink", "RGB", (60, 30), lambda d: d.text((2, 2), "St", fill="red", font=FONT, stroke_width=1))
draw("text direction ttb", "L", (60, 60), lambda d: d.text((2, 2), "ab\ncd", fill=255, font=FONT, direction="ttb"))
draw("multiline_text", "L", (60, 40), lambda d: d.multiline_text((2, 2), "ab\ncd", fill=255, font=FONT, align="right"))
draw("text default fill", "RGB", (40, 20), lambda d: d.text((2, 2), "ok", font=FONT), "black")
d = ImageDraw.Draw(Image.new("L", (10, 10)))
for text in ["label", "a\nbc", "", b"xy", "nul\0x"]:
    case("textbbox %r" % (text,), lambda: print("textbbox %r" % (text,), d.textbbox((3, 4), text, font=FONT),
                                               d.textbbox((3, 4), text, font=FONT, align="center", spacing=1)))
    case("textlength %r" % (text,), lambda: print("textlength %r" % (text,), d.textlength(text, font=FONT)))
print("font", FONT.getbbox("Ag"), FONT.getlength("Ag"), FONT.getbbox(""), FONT.getlength("x" * 10), FONT.getbbox(b"ab"))
case("font long", lambda: FONT.getlength("x" * 1000001))
case("font non latin-1", lambda: FONT.getlength("€"))

# images
ro = Image.fromarray(arr(4, 5))
ImageDraw.Draw(ro).point((1, 1), fill=255)
print("from array", ro.readonly, px(ro))
for mode in ["P"]:
    case("Draw %s" % mode, lambda: ImageDraw.Draw(Image.new("RGB", (4, 4)).convert("L"), "P"))

# a seeded mix: random shapes in every mode
COLORS = ["red", "black", "white", "lightblue", "#123456", "green", (10, 200, 30), (5, 6, 7, 128), 77, 0, 255]
for s in range(150):
    R = random.Random(s)
    mode = R.choice(["RGB", "RGBA", "L", "LA", "1", "I;16", "RGB"])
    w, h = R.randrange(1, 40), R.randrange(1, 30)
    im = Image.new(mode, (w, h), R.choice([0, 128, "white"]) if mode != "I;16" else 300)
    blend = mode == "RGB" and R.random() < 0.3
    d = ImageDraw.Draw(im, "RGBA" if blend else None)

    def coord(n):
        t = R.random()
        if t < 0.6:
            return R.randrange(-10, n + 10)
        if t < 0.85:
            return round(R.uniform(-5, n + 5), 2)
        return R.randrange(0, max(1, n))

    def col():
        c = R.choice(COLORS + [None])
        if mode in ("L", "1", "I;16") and isinstance(c, tuple):
            c = c[0]
        if mode == "LA" and isinstance(c, tuple):
            c = c[:2]
        return c

    for k in range(R.randrange(1, 6)):
        op = R.choice(["rect", "ellipse", "line", "point", "poly", "text", "circle"])
        if op in ("rect", "ellipse"):
            x0, y0 = coord(w), coord(h)
            x1, y1 = x0 + R.randrange(0, 40), y0 + R.randrange(0, 30)
            getattr(d, "rectangle" if op == "rect" else "ellipse")([x0, y0, x1, y1], fill=col(), outline=col(),
                                                                    width=R.choice([0, 1, 1, 2, 3, 5, 9]))
        elif op == "circle":
            d.circle((coord(w), coord(h)), R.randrange(0, 20), fill=col(), outline=col(), width=R.choice([1, 2, 4]))
        elif op == "line":
            d.line([(coord(w), coord(h)) for _ in range(R.randrange(1, 5))], fill=col(),
                   width=R.choice([0, 1, 1, 2, 3, 4, 7, 12]))
        elif op == "point":
            d.point([(coord(w), coord(h)) for _ in range(R.randrange(1, 6))], fill=col())
        elif op == "poly":
            d.polygon([(coord(w), coord(h)) for _ in range(R.randrange(2, 7))], fill=col(), outline=col(),
                      width=R.choice([1, 1, 2, 3, 6]))
        else:
            d.text((coord(w), coord(h)), R.choice(["label", "Ag", "x", "a\nbc\ndef", "", "1 2  3"]), fill=col(),
                   font=FONT, align=R.choice(["left", "center", "right"]), spacing=R.choice([0, 4, 7]))
    print("mix %d %s %s" % (s, blend, px(im)))
