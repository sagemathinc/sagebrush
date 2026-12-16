# What Sagebrush's PIL refuses (NotImplementedError, "... is not in Sagebrush
# yet") where Pillow 12.3.0 would give an answer: test_refusals.out is
# Sagebrush's own output.
import importlib.metadata
import io

import numpy as np
import PIL
from PIL import Image

from _imgs import arr, case


def exec_import(name):
    exec("from PIL import %s" % name, {})


def refuse(label, fn):
    try:
        fn()
    except NotImplementedError as e:
        print("%s: NotImplementedError: %s" % (label, e))
    except Exception as e:
        print("%s: !! %s: %s" % (label, type(e).__name__, e))
    else:
        print("%s: !! no error" % label)


print("version", PIL.__version__, importlib.metadata.version("pillow"), importlib.metadata.version("Pillow"))
rgb = Image.fromarray(arr(4, 6, 3))
refuse("open JPEG", lambda: Image.open("data/x.jpg"))
refuse("open GIF bytes", lambda: Image.open(io.BytesIO(b"GIF89a" + b"\0" * 20)))
refuse("open BMP bytes", lambda: Image.open(io.BytesIO(b"BM" + b"\0" * 40)))
refuse("save JPEG", lambda: rgb.save(io.BytesIO(), "JPEG"))
refuse("save .jpg", lambda: rgb.save("data/never-written.jpg"))
refuse("save pnginfo", lambda: rgb.save(io.BytesIO(), "PNG", pnginfo=object()))
refuse("save exif", lambda: rgb.save(io.BytesIO(), "PNG", exif=b"Exif"))
for mode in ["P", "CMYK", "I", "F", "YCbCr", "HSV", "LAB", "RGBX", "PA", "I;16"]:
    refuse("convert " + mode, lambda: rgb.convert(mode))
refuse("convert matrix", lambda: rgb.convert("L", matrix=(0.3, 0.5, 0.2, 0)))
refuse("rotate 45", lambda: rgb.rotate(45))
refuse("rotate 90 non-square", lambda: rgb.rotate(90))
refuse("rotate 180 center", lambda: rgb.rotate(180, center=(1, 1)))
refuse("fromarray float64", lambda: Image.fromarray(np.zeros((2, 2))))
refuse("fromarray float32", lambda: Image.fromarray(np.zeros((2, 2), dtype=np.float32)))
refuse("fromarray int32", lambda: Image.fromarray(np.zeros((2, 2), dtype=np.int32)))
refuse("fromarray uint16", lambda: Image.fromarray(np.zeros((2, 2), dtype=np.uint16)))
refuse("fromarray mode P", lambda: Image.fromarray(arr(2, 2), mode="P"))
for mode in ["P", "CMYK", "F", "I"]:
    refuse("new " + mode, lambda: Image.new(mode, (2, 2)))
for name in ["filter", "paste", "getdata", "point", "histogram", "quantize", "transform", "putalpha", "getextrema",
             "getpalette", "im"]:
    refuse("Image.Image." + name, lambda: getattr(rgb, name))
refuse("tobytes encoder", lambda: rgb.tobytes("raw", "BGR"))
refuse("frombytes rawmode", lambda: Image.frombytes("RGB", (1, 1), b"abc", "raw", "BGR"))
p = Image.open("data/p4.png")
refuse("P palette", lambda: p.palette)
refuse("P putpixel rgb", lambda: p.putpixel((0, 0), (1, 2, 3)))
d = Image.open("data/p_dup.png")
refuse("P dup getpixel", lambda: d.getpixel((0, 0)))
refuse("P dup asarray", lambda: np.asarray(d))
refuse("P dup save", lambda: d.save(io.BytesIO(), "PNG"))
print("P dup convert", np.asarray(d.convert("RGB")).tolist())
for name in ["ImageOps", "ImageFilter", "ImageEnhance", "ImageChops", "ImageDraw2"]:
    refuse("PIL." + name, lambda: getattr(PIL, name))
refuse("from PIL import ImageOps", lambda: exec_import("ImageOps"))
for name in ["blend", "composite", "alpha_composite", "frombuffer", "linear_gradient", "Exif"]:
    refuse("Image." + name, lambda: getattr(Image, name))
case("PIL.nosuch", lambda: getattr(PIL, "nosuch"))
case("Image.nosuch", lambda: getattr(Image, "nosuch"))
case("Image.ANTIALIAS", lambda: getattr(Image, "ANTIALIAS"))
case("im.nosuch", lambda: getattr(rgb, "nosuch"))
print("display", rgb._repr_png_()[:8], Image.open("data/p_dup.png")._repr_png_()[:8])

# a PNG larger than Sagebrush's decoder reads
from _imgs import png, chunk
refuse("open 16385 x 1", lambda: Image.open(io.BytesIO(png(16385, 1, 8, 0, b"\0" + b"\5" * 16385))))
refuse("open 1 x 16385", lambda: Image.open(io.BytesIO(png(1, 16385, 8, 0, b"\0\5" * 16385))))
# a P image whose palette repeats a color: alpha that differs between the repeats, equality of other images
b = png(2, 1, 8, 3, b"\0\0\1", plte=b"\1\2\3\1\2\3", extra=chunk(b"tRNS", b"\x09\x09"))
dd = Image.open(io.BytesIO(b))
dd.info["transparency"] = 0
refuse("P dup transparency 0", lambda: dd.convert("RGBA"))
dd = Image.open(io.BytesIO(b))
refuse("P dup eq transposed", lambda: dd.copy() == dd.transpose(Image.Transpose.FLIP_LEFT_RIGHT))
# formats Pillow reads by their contents
tga = bytes([0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 1, 0, 8, 0x20]) + b"\1\2"
sgi = (474).to_bytes(2, "big") + bytes([0, 1, 0, 1, 0, 2, 0, 1, 0, 1]) + b"\0" * 500 + b"\1\2"
pcx = bytes([10, 5, 1, 8, 0, 0, 0, 0, 1, 0, 0, 0]) + b"\0" * 53 + bytes([1, 2, 0]) + b"\0" * 60 + b"\1\2"
for name, data in [("PPM", b"P5 2 1 255\n\1\2"), ("PGM text", b"P2 2 1 255\n1 2\n"), ("SGI", sgi), ("PCX", pcx),
                   ("TGA", tga), ("WEBP", b"RIFF\x24\0\0\0WEBPVP8 " + b"\0" * 24)]:
    refuse("open " + name, lambda: Image.open(io.BytesIO(data)))
# a P image whose palette repeats a color, made smaller two ways: its indices may differ though its colors
# don't (Pillow: False here), so equality refuses rather than answer True
dup4 = png(4, 1, 8, 3, b"\0\0\1\0\1", extra=chunk(b"PLTE", b"\x0a\x14\x1e" * 2))
t1, t2 = Image.open(io.BytesIO(dup4)), Image.open(io.BytesIO(dup4))
t1.thumbnail((1, 1), Image.Resampling.NEAREST)
t2.thumbnail((2, 1), Image.Resampling.NEAREST)
t2.thumbnail((1, 1), Image.Resampling.NEAREST)
refuse("p_dup thumbnail eq", lambda: t1 == t2)

# ImageDraw and ImageFont: the default font is Pillow's bitmap font (Pillow's, with FreeType, is TrueType), and
# what needs FreeType or Pillow's clipped ellipses is refused
from PIL import ImageDraw, ImageFont
canvas = Image.new("RGB", (40, 20), "white")
dr = ImageDraw.Draw(canvas)
dr.text((2, 2), "label", fill="black")
print("default font text", type(ImageFont.load_default()).__name__, ImageFont.load_default() is ImageFont.load_default_imagefont(),
      dr.textbbox((2, 2), "label"), dr.textlength("label"), np.asarray(canvas)[2:13, 2:32].min(axis=2).tolist()[3][:12])
for name in ["arc", "chord", "pieslice", "rounded_rectangle", "regular_polygon", "shape"]:
    refuse("ImageDraw." + name, lambda: getattr(dr, name))
refuse("line joint curve", lambda: dr.line([(1, 1), (20, 15), (38, 2)], fill="red", width=6, joint="curve"))
refuse("text font_size", lambda: dr.text((1, 1), "x", font_size=20))
refuse("text embedded_color", lambda: dr.text((1, 1), "x", embedded_color=True))
refuse("draw P", lambda: ImageDraw.Draw(Image.open("data/p4.png")))
refuse("coordinates ndarray", lambda: dr.point(np.array([[1.0, 2.0]], dtype=np.float32)))
refuse("bitmap L", lambda: dr.bitmap((0, 0), Image.new("L", (2, 2), 9)))
refuse("line 2**30 sloped, past its first minor step", lambda: ImageDraw.Draw(Image.new("L", (4, 3))).line(
    (0, 0, 1073741824, 536870912), fill=255))
# (a refusal comes before anything is drawn: a retry without what was refused draws on the image as it was)
retry = Image.new("RGB", (32, 24), "white")
rd = ImageDraw.Draw(retry, "RGBA")
pts, c = [(3, 17), (16, 4), (29, 17)], (255, 0, 0, 128)
refuse("line joint curve, blended", lambda: rd.line(pts, fill=c, width=6, joint="curve"))
print("after the refusal", retry.getpixel((8, 12)), np.asarray(retry).min())
rd.line(pts, fill=c, width=6)
print("after the retry", retry.getpixel((8, 12)))
poly = Image.new("L", (4, 3))
refuse("polygon whose outline overflows, filled", lambda: ImageDraw.Draw(poly).polygon(
    [(0, 0), (1073741824, 536870912), (0, 2)], fill=50, outline=255))
refuse("line whose third segment overflows", lambda: ImageDraw.Draw(poly).line(
    [(0, 2), (3, 2), (0, 1), (1073741824, 536870912)], fill=255))
print("untouched", poly.tobytes().hex())
refuse("floodfill", lambda: ImageDraw.floodfill(canvas, (1, 1), (0, 0, 0)))
refuse("load_default size", lambda: ImageFont.load_default(12))
refuse("truetype", lambda: ImageFont.truetype("DejaVuSans.ttf", 12))
refuse("ImageFont.load", lambda: ImageFont.load("font.pil"))
refuse("FreeTypeFont", lambda: ImageFont.FreeTypeFont)
refuse("getmask", lambda: ImageFont.load_default().getmask("x"))
case("ImageFont.nosuch", lambda: ImageFont.nosuch)
case("draw.nosuch", lambda: dr.nosuch)
