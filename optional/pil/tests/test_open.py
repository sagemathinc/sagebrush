# Image.open on PNG files (tests/data, written by Pillow 12.3.0): mode, size,
# format, info, the pixels as NumPy arrays, getpixel, file objects and paths,
# the context manager and closed images.  test_open.out is Pillow 12.3.0's
# output (CPython 3.14, NumPy 2.5.1): python3 -I test_open.py > test_open.out
import io
import pathlib

import numpy as np
from PIL import Image, UnidentifiedImageError

from _imgs import digest, case

names = ["rgb", "rgba", "l", "la", "one", "p1", "p4", "p8", "p_trns_index", "p_trns_bytes", "l_trns",
         "rgb_trns", "l16", "meta", "chunks", "rgb16", "rgba16", "la16", "l2", "l4"]
for name in names:
    im = Image.open("data/%s.png" % name)
    a = np.asarray(im)
    print(name, type(im).__name__, im.format, im.format_description, im.mode, im.size, im.width, im.height)
    print("  info", im.info)
    print("  array", digest(a), a.flags.writeable)
    b = np.array(im)
    print("  np.array", b.dtype, b.flags.writeable, bool((a == b).all()))
    print("  getbands", im.getbands(), "pixel", im.getpixel((0, 0)), im.getpixel((-1, -1)), im.getpixel((0.7, 0.2)))

im = Image.open("data/p_dup.png")
print("p_dup", im.mode, im.size, im.convert("RGB").getpixel((0, 0)), np.asarray(im.convert("RGBA")).tolist())

# a binary file object, bytes in a BytesIO, a pathlib path
with open("data/rgb.png", "rb") as f:
    im = Image.open(f)
    print("fileobj", im.mode, im.size, im.filename == "", digest(np.asarray(im)))
im = Image.open(io.BytesIO(open("data/la.png", "rb").read()))
print("bytesio", im.mode, im.size, digest(np.asarray(im)))
im = Image.open(pathlib.Path("data/l.png"))
print("path", im.mode, im.filename, digest(np.asarray(im)))
print("is Image", isinstance(im, Image.Image))

# the context manager, close
with Image.open("data/rgb.png") as im:
    print("with", np.asarray(im).shape)
print("after with", im.size)
case("getpixel closed", lambda: print(im.getpixel((0, 0))))
case("load after with", lambda: print(type(im.load()).__name__))
im.close()
case("getpixel closed", lambda: im.getpixel((0, 0)))
case("asarray closed", lambda: np.asarray(im))
case("convert closed", lambda: im.convert("L"))
print("closed size", im.size, im.mode)

# errors
case("txt", lambda: Image.open("data/notimg.txt"))
case("missing", lambda: Image.open("data/no-such-file.png"))
case("mode", lambda: Image.open("data/rgb.png", "w"))
case("stringio", lambda: Image.open(io.StringIO("x")))
case("formats", lambda: Image.open("data/rgb.png", formats="PNG"))
try:
    Image.open("data/notimg.txt")
except UnidentifiedImageError as e:
    print("UnidentifiedImageError is OSError", isinstance(e, OSError))

# load(): pixel access
im = Image.open("data/rgba.png")
px = im.load()
print("px", px[0, 0], px[3, 2], px[-1, -1])
px[1, 1] = (1, 2, 3, 4)
print("px set", im.getpixel((1, 1)))
