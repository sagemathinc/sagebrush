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

# the raw codec's stride and ystep: tobytes("raw", mode, stride, ystep), frombytes likewise
def tob(label, fn):
    r = case(label, fn)
    if r is not None:
        print("%s: %d %r" % (label, len(r), r[:40]))


print("stride L 1x1", Image.new("L", (1, 1), 42).tobytes("raw", "L", 2))
run("frombytes stride L 1x1", lambda: Image.frombytes("L", (1, 1), b"*\x00", "raw", "L", 2))
data = arr(40, seed=5).tobytes()
for m, a in [("L", arr(2, 3)), ("1", arr(2, 3) > 100), ("1", arr(2, 9) > 100), ("RGB", arr(2, 2, 3)),
             ("LA", arr(2, 2, 2)), ("RGBA", arr(2, 2, 4))]:
    im = Image.fromarray(a)
    for args in [(m, 0), (m, 1), (m, 3), (m, 4), (m, 7), (m, 8), (m, 9), (m, 17), (m, -1), (m, -9), (m, 0, -1),
                 (m, 9, -1), (m, 9, -2), (m, 9, 0), (m, 9, 2), (m, -9, -1), ((m, 9),), ((m, 9, -1),),
                 (m, np.int64(9)), (m, True), (m, 9, -1, 3), (m, 2.0), (m, None), (m, 9, 1.0)]:
        tob("tobytes %s %s %r" % (m, im.size, args), lambda: im.tobytes("raw", *args))
        run("frombytes %s %s %r" % (m, im.size, args), lambda: Image.frombytes(m, im.size, data, "raw", *args))
i16 = Image.frombytes("I;16", (2, 2), bytes(range(1, 9)))
for args in [("I;16", 5), ("I;16", 3), ("I;16", 0, -1), ("I;16", 5, -1)]:
    tob("tobytes I;16 %r" % (args,), lambda: i16.tobytes("raw", *args))
    run("frombytes I;16 %r" % (args,), lambda: Image.frombytes("I;16", (2, 2), bytes(range(1, 14)), "raw", *args))
L32 = Image.fromarray(arr(2, 3))
for s in [65536, 65537, 2 ** 31 - 1, 2 ** 31, 2 ** 32 - 1, 2 ** 32, 2 ** 32 + 4, -2 ** 31 - 1, -2 ** 63,
          -2 ** 63 - 1, 2 ** 63]:
    r = case("tobytes stride %d" % s, lambda: L32.tobytes("raw", "L", s))
    if r is not None:
        print("tobytes stride %d: %d %r %r" % (s, len(r), r[:8], sorted(set(r[8:]))))
    run("frombytes stride %d" % s, lambda: Image.frombytes("L", (3, 2), bytes(9), "raw", "L", s))
for y in [2 ** 31, 2 ** 32, -2 ** 31 - 1, 2 ** 63]:
    tob("tobytes ystep %d" % y, lambda: L32.tobytes("raw", "L", 0, y))
    run("frombytes ystep %d" % y, lambda: Image.frombytes("L", (3, 2), bytes(range(9)), "raw", "L", 0, y))
wide = Image.new("L", (20000, 1), 7)
for s in [80000, 80001]:
    r = case("tobytes wide stride %d" % s, lambda: wide.tobytes("raw", "L", s))
    if r is not None:
        print("tobytes wide stride %d: %d %r" % (s, len(r), sorted(set(r))))
# frombytes: needs stride * (height - 1) + a row's bytes
for n in [7, 8]:
    run("frombytes stride 5 len %d" % n, lambda: Image.frombytes("L", (3, 2), bytes(range(1, n + 1)), "raw", "L", 5))
    run("frombytes stride 5 flip len %d" % n,
        lambda: Image.frombytes("L", (3, 2), bytes(range(1, n + 1)), "raw", "L", 5, -1))
run("frombytes stride 0 flip short", lambda: Image.frombytes("L", (3, 2), bytes(5), "raw", "L", 0, -1))
run("frombytes stride 70000 short", lambda: Image.frombytes("L", (3, 2), bytes(9), "raw", "L", 70000))
run("frombytes stride None data", lambda: Image.frombytes("L", (3, 2), None, "raw", "L", 5))
run("frombytes stride None data neg", lambda: Image.frombytes("L", (3, 2), None, "raw", "L", -1))
run("frombytes stride None data float", lambda: Image.frombytes("L", (3, 2), None, "raw", "L", 2.0))
run("frombytes stride bytearray", lambda: Image.frombytes("L", (2, 2), bytearray(b"\x01\x02\x00\x03\x04"),
                                                          "raw", "L", 3))
run("frombytes stride empty", lambda: Image.frombytes("L", (0, 2), b"", "raw", "L", 2.0))
tob("tobytes stride empty", lambda: Image.new("L", (2, 0)).tobytes("raw", "L", 2.0))
tob("tobytes empty args", lambda: L32.tobytes("raw", ()))
run("frombytes empty args", lambda: Image.frombytes("L", (1, 1), b"\x05", "raw", ()))
# one row: no padding after it, however long the stride
print("frombytes stride 2**31-1 1x1", Image.frombytes("L", (1, 1), b"*", "raw", "L", 2 ** 31 - 1).getpixel((0, 0)))
run("frombytes stride 2**31-1 1x2", lambda: Image.frombytes("L", (1, 2), b"*", "raw", "L", 2 ** 31 - 1))
# the stride is checked before the pixels are packed
tob("tobytes 1 4096x4096 float stride", lambda: Image.new("1", (4096, 4096)).tobytes("raw", "1", 2.0))
# the decoder's gap between rows, stride - a row's bytes, is a C int
for w, h, n in [(1, 1, 1), (1, 2, 2), (2, 1, 2), (3, 1, 3), (3, 2, 50)]:
    for s in [-2 ** 31, -2 ** 31 + 1, -2 ** 31 + 2, -2 ** 31 + 3, -2 ** 30]:
        run("frombytes stride %d %dx%d len %d" % (s, w, h, n),
            lambda: Image.frombytes("L", (w, h), bytes(range(42, 42 + n)), "raw", "L", s))
for s in [-2 ** 31, -2 ** 31 + 1]:
    tob("tobytes stride %d" % s, lambda: L32.tobytes("raw", "L", s))
run("frombytes 1 stride -2**31", lambda: Image.frombytes("1", (9, 1), b"\xa0\xff", "raw", "1", -2 ** 31 + 1))


# the arguments as PyNumber_Index takes them: an int subclass's own value,
# another type's __index__ (its errors as they are)
class IntIndex(int):
    def __index__(self):
        return 4


class FloatIndex(float):
    def __index__(self):
        return 4


class IndexError_(object):
    def __index__(self):
        raise ValueError("no index")


class IndexFloat(object):
    def __index__(self):
        return 2.0


L22 = Image.frombytes("L", (2, 2), b"\x01\x02\x03\x04")
for label, args in [("int subclass stride", ("L", IntIndex(2))), ("int subclass ystep", ("L", 0, IntIndex(-1))),
                    ("float subclass stride", ("L", FloatIndex(2.0))), ("__index__ ValueError", ("L", IndexError_())),
                    ("__index__ float", ("L", IndexFloat())), ("np.bool_ ystep", ("L", 2, np.bool_(True))),
                    ("np.bool_ stride", ("L", np.bool_(True))), ("np.float32 stride", ("L", np.float32(3))),
                    ("np.float64 stride", ("L", np.float64(3))), ("np.uint8 stride", ("L", np.uint8(4))),
                    ("np.int8 ystep", ("L", 2, np.int8(-1)))]:
    tob("tobytes " + label, lambda: L22.tobytes("raw", *args))
    run("frombytes " + label, lambda: Image.frombytes("L", (2, 2), bytes(range(10)), "raw", *args))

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

# a derived image has pixels of its own (also for 1x1 images, whose views are contiguous)
for name, fn in [("transpose", lambda im: im.transpose(Image.Transpose.FLIP_LEFT_RIGHT)),
                 ("rotate", lambda im: im.rotate(180)), ("split", lambda im: im.split()[0]),
                 ("getchannel", lambda im: im.getchannel(0)), ("convert RGB", lambda im: im.convert("RGB")),
                 ("convert L", lambda im: im.convert("L")), ("crop", lambda im: im.crop((0, 0, 1, 1))),
                 ("resize", lambda im: im.resize((1, 1))), ("merge", lambda im: Image.merge(im.mode, im.split()))]:
    for m in ["L", "LA", "RGBA"]:
        src = Image.new(m, (1, 1), 7 if m == "L" else (7,) * len(m))
        d = fn(src)
        d.putpixel((0, 0), 13 if d.mode == "L" else (13,) * len(d.mode))
        print("own pixels", name, m, src.getpixel((0, 0)))

# np.asarray: a read-only copy of the pixels, which can't be made writable
im = Image.new("L", (1, 1), 7)
a = np.asarray(im)
im.putpixel((0, 0), 10)
print("asarray copy", a.tolist(), a.flags.writeable, np.asarray(im, dtype=np.uint8).flags.writeable,
      np.asarray(im, dtype=np.float64).flags.writeable, np.array(im).flags.writeable,
      np.asarray(Image.new("1", (2, 1), 1)).flags.writeable, np.asarray(Image.new("I;16", (2, 1))).flags.writeable)
case("asarray setflags", lambda: a.setflags(write=True))

# fromarray of a C-contiguous uint8 array: L and RGBA images on its memory, read-only until written to
for shape in [(2, 2), (2, 2, 4), (2, 2, 3), (2, 2, 2), (3,)]:
    a = np.full(shape, 7, dtype=np.uint8)
    im = Image.fromarray(a)
    a[0] = 19
    print("fromarray shared", shape, im.getpixel((0, 0)), im.readonly)
    px = im.load()
    case("fromarray px set", lambda: px.__setitem__((0, 0), 5))
    im.putpixel((0, 0), 3 if im.mode == "L" else (3,) * len(im.mode))
    a[-1] = 21
    print("   after putpixel", a.ravel().tolist()[:4], im.getpixel((0, 0)), im.getpixel((0, im.height - 1)),
          im.readonly)
a = np.full((2, 4), 7, dtype=np.uint8)[:, ::2]
im = Image.fromarray(a)
a[0, 0] = 19
print("fromarray not contiguous", im.getpixel((0, 0)), im.readonly)
a = np.full((4, 4), 7, dtype=np.uint8)
im = Image.fromarray(a)
im2, im3 = im.copy(), im.convert("L")
a[0, 0] = 1
print("fromarray copies", im.getpixel((0, 0)), im2.getpixel((0, 0)), im3.getpixel((0, 0)), im2.readonly)
im.thumbnail((2, 2))
a[0, 0] = 2
print("fromarray thumbnail", im.getpixel((0, 0)), im.readonly)

# load(): the pixel access keeps the pixels it was made on
im = Image.new("L", (2, 1), 5)
px = im.load()
px[0.2, 0.4] = 35
print("px float", im.getpixel((0, 0)), px[1.9, 0.2])
case("px list get", lambda: px[[0, 0]])
case("px list set", lambda: px.__setitem__([0, 0], 3))
case("px np color", lambda: px.__setitem__((0, 0), np.uint8(11)))
im = Image.fromarray(np.array([[1, 2], [3, 4]], dtype=np.uint8)).copy()
px = im.load()
im.thumbnail((1, 1), Image.Resampling.NEAREST)
print("px after thumbnail", px[0, 0], px[1, 1], im.getpixel((0, 0)))
px[0, 0] = 9
print("px after thumbnail set", im.getpixel((0, 0)))
px = im.load()
im.close()
print("px after close", px[0, 0])

# argument types and lengths, as Pillow's C layer parses them
rgb = Image.new("RGB", (4, 4), (1, 2, 3))
L1 = Image.new("L", (1, 1), 7)
for label, fn in [("transpose float", lambda: L1.transpose(2.0)), ("transpose str", lambda: L1.transpose("a")),
                  ("getchannel float", lambda: L1.getchannel(0.0)), ("getchannel None", lambda: L1.getchannel(None)),
                  ("getchannel I;16", lambda: Image.new("I;16", (1, 1)).getchannel(0)),
                  ("resize filter float", lambda: rgb.resize((2, 2), 2.0)),
                  ("resize 1 filter float", lambda: Image.new("1", (4, 4)).resize((2, 2), 2.0)),
                  ("resize box 3", lambda: rgb.resize((2, 2), box=(0, 0, 4))),
                  ("resize box 5", lambda: rgb.resize((2, 2), box=(0, 0, 4, 4, 1))),
                  ("resize box list", lambda: rgb.resize((2, 2), box=[0, 0, 4, 4])),
                  ("resize size 3", lambda: rgb.resize((2, 2, 2))), ("resize size 1", lambda: rgb.resize((2,))),
                  ("reduce 1", lambda: rgb.reduce((2,))), ("reduce 3", lambda: rgb.reduce((2, 2, 2))),
                  ("reduce float", lambda: rgb.reduce(2.0)), ("reduce list", lambda: rgb.reduce([2, 2])),
                  ("reduce box 3", lambda: rgb.reduce(2, box=(0, 0, 4))),
                  ("new np.uint8", lambda: Image.new("L", (1, 1), np.uint8(13))),
                  ("new RGB np.int64", lambda: Image.new("RGB", (1, 1), np.int64(13))),
                  ("new RGB np tuple", lambda: Image.new("RGB", (1, 1), (np.uint8(13), 1, 2))),
                  ("new I;16 np", lambda: Image.new("I;16", (1, 1), np.uint16(300))),
                  ("putpixel np", lambda: L1.copy().putpixel((0, 0), np.uint8(9)))]:
    run(label, fn)

# frombytes: a bytes-like object (not looked at for an empty image)
for label, data in [("int", 8), ("list", [42]), ("str", "a"), ("bytearray", bytearray(b"*")),
                    ("memoryview", memoryview(b"*")), ("ndarray", np.array([42], dtype=np.uint8)),
                    ("ndarray u16", np.array([258], dtype=np.uint16)),
                    ("not contiguous", np.arange(8, dtype=np.uint8)[::4])]:
    run("frombytes " + label, lambda: Image.frombytes("L", (1, 1), data))
    run("frombytes 1 " + label, lambda: Image.frombytes("1", (1, 1), data))
run("frombytes None empty", lambda: Image.frombytes("L", (0, 0), None))

# merge: one band of the image's own mode; the first band of several any one-band mode
for mode, bm in [("I;16", "I;16"), ("1", "1"), ("L", "1"), ("1", "L"), ("L", "I;16"), ("I;16", "L")]:
    run("merge %s [%s]" % (mode, bm), lambda: Image.merge(mode, [Image.new(bm, (2, 1), 300 if bm == "I;16" else 1)]))
run("merge RGB [I;16, L, L]", lambda: Image.merge("RGB", [Image.new("I;16", (1, 1), 300), Image.new("L", (1, 1), 1),
                                                         Image.new("L", (1, 1), 2)]))
run("merge RGB [I;16 4x2, L, L]", lambda: Image.merge("RGB", [
    Image.frombytes("I;16", (4, 2), np.array([300, 600, 900, 1200, 5, 6, 7, 8], dtype="<u2").tobytes()),
    Image.new("L", (4, 2), 7), Image.new("L", (4, 2), 7)]))
run("merge RGB [1, L, L]", lambda: Image.merge("RGB", [Image.new("1", (1, 1), 1), Image.new("L", (1, 1), 1),
                                                      Image.new("L", (1, 1), 1)]))
run("merge LA [LA, L]", lambda: Image.merge("LA", [Image.new("LA", (1, 1)), Image.new("L", (1, 1))]))
run("merge P [P]", lambda: Image.merge("P", [Image.open("data/p_trns_index.png")]).convert("RGBA"))

# a P image's channel: a P image
p = Image.open("data/p_trns_index.png")
for ch in [p.getchannel(0), p.getchannel("P"), p.split()[0]]:
    print("P channel", ch.mode, ch.info, bool((np.asarray(ch) == np.asarray(p)).all()),
          bool((np.asarray(ch.convert("RGBA")) == np.asarray(p.convert("RGBA"))).all()))

# a P image whose palette repeats a color: equality and display
dd = Image.open("data/p_dup.png")
print("p_dup eq", dd == Image.open("data/p_dup.png"), dd.copy() == dd.copy(), dd == dd.copy(),
      dd.getchannel(0).mode, dd.getchannel(0).info, type(dd._repr_png_()).__name__)
