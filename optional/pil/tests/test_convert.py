# Image.convert between the modes Sagebrush's PIL has (1, L, LA, RGB, RGBA,
# and from P and I;16), every pixel compared (a digest of the array): Pillow's
# ITU-R 601-2 luma (L = R * 299/1000 + G * 587/1000 + B * 114/1000, in its
# fixed point form), Floyd-Steinberg dithering to 1, thresholds without
# dithering, transparency in info.  test_convert.out is Pillow 12.3.0's output:
#     python3 -s -E test_convert.py > test_convert.out
import warnings

import numpy as np
from PIL import Image

from _imgs import arr, run, show

modes = ["1", "L", "LA", "RGB", "RGBA"]
src = {
    "1": Image.fromarray(arr(9, 14, seed=1) > 100),
    "L": Image.fromarray(arr(9, 14, seed=2)),
    "LA": Image.fromarray(arr(9, 14, 2, seed=3)),
    "RGB": Image.fromarray(arr(9, 14, 3, seed=4)),
    "RGBA": Image.fromarray(arr(9, 14, 4, seed=5)),
}
for m in modes:
    for to in modes:
        run("%s->%s" % (m, to), lambda: src[m].convert(to))
    run("%s->1 NONE" % m, lambda: src[m].convert("1", dither=Image.Dither.NONE))
    run("%s->None" % m, lambda: src[m].convert())

# every gray level and a sweep of colors through L, 1 and 1 without dithering
ramp = Image.fromarray(np.arange(256, dtype=np.uint8).reshape(16, 16))
run("ramp->1", lambda: ramp.convert("1"))
run("ramp->1 NONE", lambda: ramp.convert("1", dither=Image.NONE))
cube = Image.fromarray(arr(32, 32, 3, seed=9))
for to in ["L", "1", "LA"]:
    run("cube->" + to, lambda: cube.convert(to))
run("cube->1 NONE", lambda: cube.convert("1", dither=Image.Dither.NONE))
print("L(255,0,0)", Image.new("RGB", (1, 1), (255, 0, 0)).convert("L").getpixel((0, 0)),
      "L(0,255,0)", Image.new("RGB", (1, 1), (0, 255, 0)).convert("L").getpixel((0, 0)),
      "L(0,0,255)", Image.new("RGB", (1, 1), (0, 0, 255)).convert("L").getpixel((0, 0)))
big = Image.fromarray(arr(40, 61, 3, seed=10))
run("big->L", lambda: big.convert("L"))
run("big->1", lambda: big.convert("1"))
run("big L->1", lambda: big.convert("L").convert("1"))

# mode 1 images holding values other than 0 and 255
one = Image.new("1", (3, 2), 1)
one.putpixel((1, 1), 7)
for to in ["L", "RGB", "RGBA", "LA"]:
    run("raw1->" + to, lambda: one.convert(to))

# transparency in info
for name in ["l_trns", "rgb_trns", "p_trns_index", "p_trns_bytes", "p4", "p1", "p8"]:
    im = Image.open("data/%s.png" % name)
    for to in modes + [None]:
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            run("%s->%s" % (name, to), lambda: im.convert(to))
            for x in w:
                print("   warning", x.category.__name__, x.message)
lt = Image.new("L", (3, 2), 17)
lt.putpixel((0, 0), 5)
lt.info["transparency"] = 17
for to in ["LA", "RGBA", "RGB", "1"]:
    run("lt->" + to, lambda: lt.convert(to))
ot = Image.new("1", (3, 2), 255)
ot.putpixel((0, 0), 0)
ot.info["transparency"] = 255
run("1t->RGBA", lambda: ot.convert("RGBA"))
rt = Image.fromarray(np.array([[[1, 2, 3], [4, 5, 6]], [[1, 2, 3], [9, 9, 9]]], dtype=np.uint8))
rt.info["transparency"] = (1, 2, 3)
for to in ["LA", "RGBA", "L"]:
    run("rt->" + to, lambda: rt.convert(to))

# 16-bit gray
l16 = Image.open("data/l16.png")
for to in modes:
    run("l16->" + to, lambda: l16.convert(to))
small = Image.new("I;16", (2, 2), 200)
small.putpixel((1, 1), 300)
small.info["transparency"] = 200
for to in ["L", "RGBA", "LA"]:
    run("i16t->" + to, lambda: small.convert(to))

# an RGB image's transparency: each value's low byte against the pixel
from _imgs import png, chunk
import io
import struct
for t in [(257, 514, 771), (258, 2, 3), (511, 2, 3)]:
    for depth in (8, 16):
        raw = b"\0" + (bytes([1, 2, 3, 2, 2, 3, 255, 2, 3]) if depth == 8
                       else struct.pack(">9H", 257, 514, 771, 514, 514, 771, 65535, 514, 771))
        im = Image.open(io.BytesIO(png(3, 1, depth, 2, raw, extra=chunk(b"tRNS", struct.pack(">3H", *t)))))
        for to in ["RGBA", "LA", "L", "RGB"]:
            run("rgb%d trns %s ->%s" % (depth, t, to), lambda: im.convert(to))

# a P image whose palette repeats a color: transparency taken out or kept
b = png(2, 1, 8, 3, b"\0\0\1", plte=b"\1\2\3\1\2\3", extra=chunk(b"tRNS", b"\x09\x09"))
for label, t in [("none", None), ("same", b"\x09\x09"), ("longer", b"\x09\x09\x01"), ("both 0", b"\0\0")]:
    im = Image.open(io.BytesIO(b))
    if t is None:
        del im.info["transparency"]
    else:
        im.info["transparency"] = t
    for to in ["RGBA", "LA"]:
        run("p_dup transparency %s ->%s" % (label, to), lambda: im.convert(to))
