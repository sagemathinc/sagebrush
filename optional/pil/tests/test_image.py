# Image.new, fromarray, frombytes, crop, copy, transpose, rotate, getpixel,
# putpixel, split, merge, getchannel, tobytes, the constants and enums, and
# PIL.ImageColor.  test_image.out is Pillow 12.3.0's output:
#     python3 -s -E test_image.py > test_image.out
import re

import numpy as np
from PIL import Image, ImageColor

from _imgs import arr, run, case, show, digest

R, T = Image.Resampling, Image.Transpose
print("constants", Image.NEAREST, Image.BILINEAR, Image.BICUBIC, Image.LANCZOS, Image.BOX, Image.HAMMING,
      Image.FLIP_LEFT_RIGHT, Image.FLIP_TOP_BOTTOM, Image.ROTATE_90, Image.ROTATE_180, Image.ROTATE_270,
      Image.TRANSPOSE, Image.TRANSVERSE, Image.FLOYDSTEINBERG, Image.NONE)
print("enums", repr(R.BILINEAR), [m.name for m in R], [m.name for m in T], [m.name for m in Image.Dither],
      R.LANCZOS == 1, isinstance(R.BOX, int))

# new
for mode, color in [("RGB", 0), ("RGB", (10, 20, 30)), ("RGB", "red"), ("RGB", "#123"), ("RGBA", "#11223344"),
                    ("RGBA", (1, 2, 3)), ("L", 7), ("L", "white"), ("L", (300,)), ("L", -5), ("LA", (9, 8)),
                    ("LA", "blue"), ("1", 1), ("1", "white"), ("1", 0), ("RGB", -5), ("RGB", 0x11223344),
                    ("RGBA", 0x11223344), ("LA", 300), ("I;16", 70000), ("I;16", 513), ("RGB", None),
                    ("RGB", "hsl(120, 50%, 40%)"), ("L", 0.5), ("RGB", 0.5), ("RGB", [1, 2, 3]),
                    ("RGB", (1, 2)), ("L", (1, 2)), ("RGB", "nocolor"), ("RGB", (1.5, 2, 3))]:
    run("new %s %r" % (mode, color), lambda: Image.new(mode, (3, 2), color))
run("new default", lambda: Image.new("RGB", (2, 2)))
run("new 0x0", lambda: Image.new("L", (0, 0)))
run("new list size", lambda: Image.new("L", [2, 3], 4))
for bad in [(2,), (-1, 2), "ab", (1.5, 2)]:
    run("new size %r" % (bad,), lambda: Image.new("L", bad))
run("new bad mode", lambda: Image.new("XYZ", (2, 2)))

# fromarray
for a in [arr(3, 4), arr(3, 4, 2), arr(3, 4, 3), arr(3, 4, 4), arr(3, 4) > 99, arr(5), arr(3, 4)[:, ::2],
          arr(4, 3, 3)[::-1], np.zeros((2, 0), dtype=np.uint8), np.zeros((3, 4, 5), dtype=np.uint8),
          np.zeros((3, 4, 1), dtype=np.uint8), np.zeros((3, 4), dtype=np.int64), np.zeros((3, 4, 3), dtype=np.float64),
          np.zeros((2, 2, 2, 2), dtype=np.uint8), (arr(3, 4, 3) > 3)]:
    run("fromarray %s %s" % (a.shape, a.dtype), lambda: Image.fromarray(a))
run("fromarray mode", lambda: Image.fromarray(arr(3, 4), mode="L"))
run("fromarray image", lambda: Image.fromarray(Image.new("RGB", (2, 2), "red")))
run("fromarray list", lambda: Image.fromarray([[1, 2], [3, 4]]))
b = Image.fromarray(np.array([[True, False]]))
print("bool pixels", b.getpixel((0, 0)), b.getpixel((1, 0)), b.tobytes())

# np.asarray round trip
for a in [arr(5, 6), arr(5, 6, 2), arr(5, 6, 3), arr(5, 6, 4), arr(5, 6) > 128]:
    im = Image.fromarray(a)
    b = np.asarray(im)
    print("roundtrip", im.mode, b.shape, b.dtype, bool((b == a).all()), b.flags.writeable,
          np.array(im).flags.writeable, np.asarray(im, dtype=np.float64).dtype)

# tobytes / frombytes
for m, a in [("L", arr(3, 5)), ("LA", arr(3, 5, 2)), ("RGB", arr(3, 5, 3)), ("RGBA", arr(3, 5, 4)),
             ("1", arr(3, 11) > 100)]:
    im = Image.fromarray(a)
    data = im.tobytes()
    print("tobytes", m, len(data), data[:12])
    run("frombytes " + m, lambda: Image.frombytes(m, im.size, data))
print("tobytes I;16", Image.new("I;16", (2, 1), 513).tobytes())
run("frombytes I;16", lambda: Image.frombytes("I;16", (2, 1), b"\x01\x02\x03\x04"))
run("frombytes short", lambda: Image.frombytes("RGB", (2, 2), b"\x00" * 5))
run("frombytes long", lambda: Image.frombytes("L", (2, 2), bytes(range(9))))

# crop, copy
rgb = Image.fromarray(arr(7, 9, 3, seed=3))
for box in [(1, 2, 5, 6), (0, 0, 9, 7), (-2, -1, 3, 4), (6, 5, 12, 10), (2.4, 1.5, 6.6, 5.5), (3, 3, 3, 3),
            (0.5, 2.5, 1.5, 3.5), None]:
    run("crop %s" % (box,), lambda: rgb.crop(box))
run("crop bad x", lambda: rgb.crop((5, 1, 2, 3)))
run("crop bad y", lambda: rgb.crop((1, 5, 2, 3)))
p = Image.open("data/p4.png")
run("crop P", lambda: p.crop((1, 1, 4, 4)))
run("crop P rgb", lambda: p.crop((1, 1, 12, 4)).convert("RGB"))
c = rgb.copy()
c.putpixel((0, 0), (1, 2, 3))
print("copy independent", rgb.getpixel((0, 0)) != c.getpixel((0, 0)), c.getpixel((0, 0)))

# transpose and rotate
for m, src in [("L", Image.fromarray(arr(3, 5))), ("RGBA", Image.fromarray(arr(3, 5, 4))),
               ("1", Image.fromarray(arr(3, 5) > 128)), ("P", p), ("I;16", Image.open("data/l16.png"))]:
    for t in T:
        run("transpose %s %s" % (m, t.name), lambda: src.transpose(t))
    for angle in [0, 180, 360, 180.0, -180, 540]:
        run("rotate %s %s" % (m, angle), lambda: src.rotate(angle))
    for angle in [0, 90, 180, 270, -90, 360, 450]:
        run("rotate %s %s expand" % (m, angle), lambda: src.rotate(angle, expand=True))
sq = Image.fromarray(arr(4, 4, 3))
for angle in [90, 270, -270]:
    run("rotate square %s" % angle, lambda: sq.rotate(angle))
run("transpose bad", lambda: sq.transpose(9))

# getpixel / putpixel
im = Image.fromarray(arr(3, 4, 3))
for xy in [(0, 0), (3, 2), (-1, -1), (-4, -3), (4, 0), (0, 3), (-5, 0), [1, 1], (1.9, 0.9), (1,), (1, 2, 3)]:
    case("getpixel %s" % (xy,), lambda: print("getpixel %s: %s" % (xy, im.getpixel(xy))))
case("getpixel str", lambda: im.getpixel(("a", 1)))
for mode in ["L", "LA", "RGB", "RGBA", "1", "I;16"]:
    for v in [7, 300, -1, (5,), (1, 2), (1, 2, 3), (1, 2, 3, 4), (1, 2, 3, 4, 5), 0x01020304, 1.5, [1, 2, 3],
              (1.5, 2, 3), (999, -3, 4)]:
        t = Image.new(mode, (2, 2))
        r = case("putpixel %s %r" % (mode, v), lambda: t.putpixel((1, 0), v))
        print("putpixel %s %r -> %s" % (mode, v, t.getpixel((1, 0))))
t = Image.new("L", (2, 2))
for xy in [(-1, -1), (2, 0), (0, -3), (1.5, 0), [0, 1]]:
    case("putpixel at %s" % (xy,), lambda: t.putpixel(xy, 9))
print("putpixel at", np.asarray(t).tolist())
pp = Image.open("data/p4.png")
pp.putpixel((0, 0), 4)
print("putpixel P", pp.getpixel((0, 0)), pp.convert("RGB").getpixel((0, 0)))

# split, merge, getchannel, getbands
rgba = Image.fromarray(arr(3, 4, 4))
for band in rgba.split():
    show("split", band)
run("merge RGB", lambda: Image.merge("RGB", rgba.split()[:3]))
run("merge RGBA", lambda: Image.merge("RGBA", rgba.split()[::-1]))
run("merge LA", lambda: Image.merge("LA", rgba.split()[1:3]))
run("merge count", lambda: Image.merge("RGB", rgba.split()))
run("merge size", lambda: Image.merge("LA", [Image.new("L", (2, 2)), Image.new("L", (3, 2))]))
run("merge mode", lambda: Image.merge("LA", [Image.new("L", (2, 2)), Image.new("RGB", (2, 2))]))
run("getchannel A", lambda: rgba.getchannel("A"))
run("getchannel 1", lambda: rgba.getchannel(1))
run("getchannel X", lambda: rgba.getchannel("X"))
run("split L", lambda: Image.fromarray(arr(2, 2)).split()[0])

# repr, equality
print("repr", re.sub("0x[0-9A-F]+", "0x?", repr(rgba)))
o = Image.open("data/rgb.png")
print("repr open", re.sub("0x[0-9A-F]+", "0x?", repr(o)))
print("eq", rgba == rgba.copy(), rgba == rgba.convert("RGB"), o == o.copy(), o.copy() == o.copy(),
      Image.new("L", (2, 2)) == Image.new("L", (2, 2)), Image.new("L", (2, 2)) == Image.new("L", (2, 2), 1))
print("attrs", o.format, o.copy().format, o.copy().info, o.readonly, rgba.palette)

# ImageColor
for s in ["red", "RED", "#abc", "#abcd", "#a1b2c3", "#A1B2C3D4", "rgb(1, 2,3)", "rgb(10%,20%,30%)",
          "hsl(120,50%,40%)", "hsv(200,30%,60%)", "hsb(10,5%,99%)", "rgba(1,2,3,4)", "rebeccapurple", "nope"]:
    case("getrgb " + s, lambda: print("getrgb %s %s %s %s" % (s, ImageColor.getrgb(s),
                                                               ImageColor.getcolor(s, "L"),
                                                               ImageColor.getcolor(s, "RGBA"))))
print("colormap", len(ImageColor.colormap), ImageColor.colormap["orange"])

# a P image whose palette repeats a color: what works without its indices
d = Image.open("data/p_dup.png")
run("p_dup crop", lambda: d.crop((-1, -1, 2, 3)).convert("RGBA"))
run("p_dup transpose", lambda: d.transpose(Image.Transpose.ROTATE_90).convert("RGB"))
run("p_dup resize", lambda: d.resize((5, 3)).convert("L"))
run("p_dup copy", lambda: d.copy().convert("LA"))
