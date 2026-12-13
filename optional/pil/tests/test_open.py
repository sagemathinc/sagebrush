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

# Pillow's limits on text chunks: MAX_TEXT_CHUNK expanded, MAX_TEXT_MEMORY in all
import warnings
import zlib
from _imgs import png, chunk
big = zlib.compress(b"a" * 1048577)
for label, extra in [("zTXt", chunk(b"zTXt", b"k\0\0" + big)), ("iTXt", chunk(b"iTXt", b"k\0\1\0\0\0" + big)),
                     ("iCCP", chunk(b"iCCP", b"k\0\0" + big)),
                     ("zTXt at the limit", chunk(b"zTXt", b"k\0\0" + zlib.compress(b"a" * 1048576))),
                     ("text memory", b"".join(chunk(b"zTXt", b"k%d\0\0" % i + zlib.compress(b"a" * 1048576))
                                              for i in range(65)))]:
    case(label, lambda: print(label, sorted((k, len(v)) for k, v in
                                            Image.open(io.BytesIO(png(1, 1, 8, 0, b"\0\0", extra=extra))).info.items())))

# iTXt: the text with its language and translated key
im = Image.open(io.BytesIO(png(1, 1, 8, 0, b"\0\0", extra=chunk(b"iTXt", b"Description\0\0\0fr\0description\0"
                                                                + "café".encode()))))
d = im.info["Description"]
print("iTXt", im.info, type(d).__name__, type(d).__module__, d.lang, d.tkey, d == "café")

# MAX_IMAGE_PIXELS: crop too, and None for no limit
one = Image.new("L", (1, 1), 5)
Image.MAX_IMAGE_PIXELS = 10
for box in [(0, 0, 5, 5), (-3, -3, 2, 2), (0, 0, 3, 3)]:
    case("crop %s" % (box,), lambda: print("crop", box, one.crop(box).size))
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    print("crop 4x4", one.crop((0, 0, 4, 4)).size, [x.category.__name__ for x in w])
case("open at 10", lambda: Image.open("data/l.png"))
Image.MAX_IMAGE_PIXELS = None
print("no limit", Image.open("data/l.png").size, one.crop((0, 0, 50, 50)).size)
Image.MAX_IMAGE_PIXELS = int(1024 * 1024 * 1024 // 4 // 3)

# formats: in order, names Pillow doesn't have a KeyError
webp = b"RIFF\x24\0\0\0WEBPVP8 " + b"\0" * 24
for label, src, formats in [("webp [PNG]", io.BytesIO(webp), ["PNG"]), ("png [INVALID, PNG]", "data/l.png", ["INVALID", "PNG"]),
                            ("png [PNG, INVALID]", "data/l.png", ["PNG", "INVALID"]), ("png [png]", "data/l.png", ["png"]),
                            ("png []", "data/l.png", []), ("png [JPEG]", "data/l.png", ["JPEG"]),
                            ("png (PNG,)", "data/l.png", ("PNG",)), ("png [1]", "data/l.png", [1]),
                            ("garbage [INVALID]", io.BytesIO(b"garbage" * 4), ["INVALID"])]:
    try:
        print(label, Image.open(src, formats=formats).format)
    except UnidentifiedImageError:
        print(label, "unidentified")
    except Exception as e:
        print(label, type(e).__name__, e)
for label, data in [("empty", b""), ("zeros", b"\0" * 32), ("text", b"hello, not an image\n" * 3),
                    ("TGA-like", b"\0\0\2\0" + b"\0" * 20), ("RIFF junk", b"RIFF\0\0\0\0WEBPjunk" + b"\0" * 10)]:
    try:
        Image.open(io.BytesIO(data))
    except UnidentifiedImageError:
        print("unidentified", label)
