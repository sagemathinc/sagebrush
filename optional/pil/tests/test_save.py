# Image.save as PNG, read back with Image.open (Pillow's writer and reader
# under CPython, Sagebrush's under Sagebrush; the files' bytes differ, the
# decoded images must not): every mode, transparency and dpi carried over,
# file names and file objects, format detection and its errors, _repr_png_.
# test_save.out is Pillow 12.3.0's output:
#     python3 -s -E test_save.py > test_save.out
import io
import os
import tempfile

import numpy as np
from PIL import Image

from _imgs import arr, run, case, show

srcs = [
    Image.fromarray(arr(9, 14) > 100),
    Image.fromarray(arr(9, 14, seed=2)),
    Image.fromarray(arr(9, 14, 2, seed=3)),
    Image.fromarray(arr(9, 14, 3, seed=4)),
    Image.fromarray(arr(9, 14, 4, seed=5)),
    Image.fromarray(arr(1, 1, 3, seed=6)),
    Image.fromarray(arr(3, 17) > 50),
    Image.new("I;16", (3, 2), 40000),
    Image.open("data/l16.png"),
    Image.open("data/p4.png"),
    Image.open("data/p1.png"),
    Image.open("data/p8.png"),
    Image.open("data/p_trns_index.png"),
    Image.open("data/p_trns_bytes.png"),
    Image.open("data/l_trns.png"),
    Image.open("data/rgb_trns.png"),
    Image.open("data/meta.png"),
    Image.open("data/one.png"),
]


def roundtrip(im, **kw):
    b = io.BytesIO()
    im.save(b, "PNG", **kw)
    b.seek(0)
    back = Image.open(b)
    return back


for i, im in enumerate(srcs):
    back = roundtrip(im)
    show("roundtrip %d %s" % (i, im.mode), back)
    print("   same pixels", bool((np.asarray(back) == np.asarray(im)).all()), back.format)

run("dpi", lambda: roundtrip(Image.new("RGB", (2, 2)), dpi=(300, 150)))
run("transparency L", lambda: roundtrip(Image.new("L", (2, 2), 5), transparency=5))
run("transparency RGB", lambda: roundtrip(Image.new("RGB", (2, 2), (1, 2, 3)), transparency=(1, 2, 3)))
run("transparency P int", lambda: roundtrip(Image.open("data/p4.png"), transparency=3))
run("transparency RGBA", lambda: roundtrip(Image.new("RGBA", (2, 2)), transparency=3))
run("transparency RGB bad", lambda: roundtrip(Image.new("RGB", (2, 2)), transparency=3))
run("transparency L bad", lambda: roundtrip(Image.new("L", (2, 2)), transparency=(1, 2, 3)))
run("compress_level", lambda: roundtrip(Image.fromarray(arr(9, 14, 3)), compress_level=0))
run("optimize", lambda: roundtrip(Image.fromarray(arr(9, 14, 3)), optimize=True))
run("unknown option", lambda: roundtrip(Image.fromarray(arr(9, 14, 3)), quality=95))
run("converted", lambda: roundtrip(Image.open("data/rgba.png").convert("L")))

# file names: the format from the extension
d = tempfile.mkdtemp()
im = Image.fromarray(arr(5, 7, 3, seed=8))
for name in ["a.png", "b.PNG", "c.apng"]:
    path = os.path.join(d, name)
    im.save(path)
    run("file " + name, lambda: Image.open(path))
path = os.path.join(d, "d.bin")
im.save(path, format="png")
run("file format=", lambda: Image.open(path))
with open(os.path.join(d, "e.png"), "wb") as f:
    im.save(f)
run("named file object", lambda: Image.open(os.path.join(d, "e.png")))
case("no extension", lambda: im.save(os.path.join(d, "noext")))
case("unknown extension", lambda: im.save(os.path.join(d, "x.qqq")))
case("bytesio no format", lambda: im.save(io.BytesIO()))
case("unknown format", lambda: im.save(io.BytesIO(), format="QQQ"))
print("files", sorted(os.listdir(d)))
for f in os.listdir(d):
    os.remove(os.path.join(d, f))
os.rmdir(d)

# the notebook display: PNG bytes of the image
for im in srcs[:6]:
    data = im._repr_png_()
    back = Image.open(io.BytesIO(data))
    print("repr_png", im.mode, data[:8], back.mode, back.size, bool((np.asarray(back) == np.asarray(im)).all()))

# the ICC profile: kept from info, or the icc_profile option
from _imgs import png, chunk
import zlib
prof = bytes(range(256)) * 2 + b"xyz"
icc = Image.open(io.BytesIO(png(1, 1, 8, 2, b"\0\1\2\3", extra=chunk(b"iCCP", b"name\0\0" + zlib.compress(prof)))))
print("icc", roundtrip(icc).info.get("icc_profile") == prof, roundtrip(icc.convert("L")).info.get("icc_profile") == prof,
      roundtrip(Image.new("L", (1, 1)), icc_profile=b"abc").info.get("icc_profile"),
      roundtrip(icc, icc_profile=None).info.get("icc_profile") == prof, roundtrip(icc, icc_profile=b"").info)

# an empty image can't be written
for m, size in [("L", (0, 1)), ("RGB", (1, 0)), ("1", (0, 0)), ("I;16", (0, 2))]:
    case("save empty %s %s" % (m, size), lambda: Image.new(m, size).save(io.BytesIO(), "PNG"))
case("save empty, bad transparency", lambda: Image.new("L", (0, 1)).save(io.BytesIO(), "PNG", transparency=(1, 2)))
case("save empty, compress_level None", lambda: Image.new("L", (0, 1)).save(io.BytesIO(), "PNG", compress_level=None))
print("repr_png empty", Image.new("L", (0, 1))._repr_png_())

# compress_level: an int from -1 to 9; optimize
for level in [None, 3.5, "3", 10, -2, -1, 0, 9, True]:
    run("compress_level %r" % (level,), lambda: roundtrip(Image.fromarray(arr(4, 5)), compress_level=level))
run("optimize compress_level 10", lambda: roundtrip(Image.fromarray(arr(4, 5)), compress_level=10, optimize=True))
run("optimize compress_level None", lambda: roundtrip(Image.fromarray(arr(4, 5)), compress_level=None, optimize=True))

# a P image's transparency: no more entries than its palette has
p1 = Image.open("data/p1.png")
for t in [2, 0, 1, 300, -1, b"\x00\x01\x02", b""]:
    run("P transparency %r" % (t,), lambda: roundtrip(p1, transparency=t))
run("L transparency np", lambda: roundtrip(Image.new("L", (1, 1)), transparency=np.int64(3)))

# a P image whose palette repeats a color, with a profile: its notebook display keeps the profile and the colors
dupicc = Image.open(io.BytesIO(png(2, 1, 8, 3, b"\0\0\1", extra=chunk(b"iCCP", b"name\0\0" + zlib.compress(prof))
                                   + chunk(b"PLTE", b"\x0a\x14\x1e" * 2))))
back = Image.open(io.BytesIO(dupicc._repr_png_()))
print("repr_png p_dup icc", back.info.get("icc_profile") == prof, np.asarray(back.convert("RGBA")).tolist())
# the profile as a memoryview, in info or as the option: kept as Pillow keeps it
dupicc.info["icc_profile"] = memoryview(prof)
back = Image.open(io.BytesIO(dupicc._repr_png_()))
print("repr_png p_dup icc memoryview", back.info.get("icc_profile") == prof, np.asarray(back.convert("RGBA")).tolist())
print("icc memoryview", roundtrip(Image.new("L", (1, 1)), icc_profile=memoryview(b"abc")).info.get("icc_profile"),
      roundtrip(icc.convert("RGB"), icc_profile=memoryview(prof)).info.get("icc_profile") == prof)
