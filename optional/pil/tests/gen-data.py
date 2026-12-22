"""Write tests/data/: the PNG files (and one JPEG and one text file) the tests
open, made by Pillow 12.3.0 (CPython with Pillow installed):

    cd optional/pil/tests && python3 -I gen-data.py
"""
import struct
import zlib

import numpy as np
from PIL import Image, PngImagePlugin


def arr(*shape, seed=1):
    n = 1
    for s in shape:
        n *= s
    v = [((i * 2654435761 + seed * 40503) >> 7) % 256 for i in range(n)]
    return np.array(v, dtype=np.uint8).reshape(shape)


Image.fromarray(arr(9, 13, 3)).save("data/rgb.png")
Image.fromarray(arr(11, 8, 4, seed=2)).save("data/rgba.png")
Image.fromarray(arr(7, 10, seed=3)).save("data/l.png")
Image.merge("LA", [Image.fromarray(arr(6, 5, seed=4)), Image.fromarray(arr(6, 5, seed=5))]).save("data/la.png")
Image.fromarray(arr(9, 11, seed=6) > 128).save("data/one.png")
q = Image.fromarray(arr(6, 9, 3, seed=7)).quantize(5)
q.save("data/p4.png")
q.save("data/p_trns_index.png", transparency=2)
q.save("data/p_trns_bytes.png", transparency=bytes([255, 0, 128, 255, 40]))
Image.fromarray(arr(5, 6, 3, seed=8)).quantize(2).save("data/p1.png")
Image.fromarray(arr(8, 8, 3, seed=9)).quantize(200).save("data/p8.png")
dup = Image.fromarray(np.array([[0, 1, 2], [2, 1, 0]], dtype=np.uint8), "L").convert("P")
dup.putpalette([10, 20, 30, 10, 20, 30, 200, 100, 50])
dup.save("data/p_dup.png")
Image.fromarray(arr(4, 6, seed=10)).save("data/l_trns.png", transparency=17)
Image.fromarray(arr(4, 6, 3, seed=11)).save("data/rgb_trns.png", transparency=(1, 2, 3))
w = (arr(5, 4, seed=12).astype(np.uint16) * 257 + arr(5, 4, seed=13)).astype(np.uint16)
Image.fromarray(w).save("data/l16.png")
info = PngImagePlugin.PngInfo()
info.add_text("Title", "hello")
info.add_text("Comment", "compressed text", zip=True)
info.add_itxt("Author", "Ünïcödé", lang="de", tkey="Autor")
Image.fromarray(arr(3, 4, 3, seed=14)).save("data/meta.png", pnginfo=info, dpi=(72, 96))
# gAMA, sRGB, cHRM and an aspect-only pHYs, written by hand around Pillow's image
data = open("data/rgb.png", "rb").read()


def chunk(cid, payload):
    return struct.pack(">I", len(payload)) + cid + payload + struct.pack(">I", zlib.crc32(cid + payload))


i = data.index(b"IDAT") - 4
extra = (chunk(b"gAMA", struct.pack(">I", 45455)) + chunk(b"sRGB", b"\x00")
         + chunk(b"cHRM", struct.pack(">8I", 31270, 32900, 64000, 33000, 30000, 60000, 15000, 6000))
         + chunk(b"pHYs", struct.pack(">IIB", 2, 3, 0)))
open("data/chunks.png", "wb").write(data[:i] + extra + data[i:])
# 16-bit RGB, RGBA and gray with alpha, and 2- and 4-bit gray PNG files,
# written by hand
def png(w, h, depth, ctype, rows):
    raw = b"".join(b"\x00" + r for r in rows)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, depth, ctype, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b""))


open("data/rgb16.png", "wb").write(png(2, 2, 16, 2, [bytes(range(12)), bytes(range(12, 24))]))
open("data/l2.png", "wb").write(png(4, 2, 2, 0, [b"\x1b", b"\xe4"]))
open("data/l4.png", "wb").write(png(3, 2, 4, 0, [b"\x0f\x80", b"\x7a\x30"]))
open("data/la16.png", "wb").write(png(2, 1, 16, 4, [bytes([1, 2, 3, 4, 250, 6, 7, 8])]))
open("data/rgba16.png", "wb").write(png(1, 2, 16, 6, [bytes(range(30, 38)), bytes(range(200, 208))]))
Image.fromarray(arr(4, 4, 3, seed=15)).save("data/x.jpg")
open("data/notimg.txt", "w").write("hello\n")
print("ok")
