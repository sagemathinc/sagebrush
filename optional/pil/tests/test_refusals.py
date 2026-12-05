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
for name in ["ImageDraw", "ImageOps", "ImageFilter", "ImageFont", "ImageEnhance"]:
    refuse("PIL." + name, lambda: getattr(PIL, name))
refuse("from PIL import ImageDraw", lambda: exec_import("ImageDraw"))
for name in ["blend", "composite", "alpha_composite", "frombuffer", "linear_gradient", "Exif"]:
    refuse("Image." + name, lambda: getattr(Image, name))
case("PIL.nosuch", lambda: getattr(PIL, "nosuch"))
case("Image.nosuch", lambda: getattr(Image, "nosuch"))
case("Image.ANTIALIAS", lambda: getattr(Image, "ANTIALIAS"))
case("im.nosuch", lambda: getattr(rgb, "nosuch"))
print("display", rgb._repr_png_()[:8], Image.open("data/p_dup.png")._repr_png_())
