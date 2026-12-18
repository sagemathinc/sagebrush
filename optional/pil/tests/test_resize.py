# Image.resize with every filter (NEAREST, BOX, BILINEAR, HAMMING, BICUBIC,
# LANCZOS), up and down, with boxes and reducing_gap, for each mode
# (premultiplied alpha for LA and RGBA, NEAREST forced for 1 and P, 16-bit
# I;16); Image.reduce and Image.thumbnail.  Every pixel is compared (a digest
# of the array).  test_resize.out is Pillow 12.3.0's output:
#     python3 -s -E test_resize.py > test_resize.out
import numpy as np
from PIL import Image

from _imgs import arr, run, case

R = Image.Resampling
filters = [R.NEAREST, R.BOX, R.BILINEAR, R.HAMMING, R.BICUBIC, R.LANCZOS]
imgs = {
    "L": Image.fromarray(arr(17, 23, seed=1)),
    "RGB": Image.fromarray(arr(17, 23, 3, seed=2)),
    "RGBA": Image.fromarray(arr(17, 23, 4, seed=3)),
    "LA": Image.fromarray(arr(17, 23, 2, seed=4)),
}
sizes = [(10, 7), (46, 34), (23, 5), (3, 40), (1, 1), (7, 17), (50, 3)]
for m, im in imgs.items():
    for f in filters:
        for s in sizes:
            run("%s %s %s" % (m, f.name, s), lambda: im.resize(s, f))
    run("%s default" % m, lambda: im.resize((11, 9)))
    run("%s same size" % m, lambda: im.resize(im.size))

# smooth images (where rounding matters most) and a gradient
grad = Image.fromarray(((np.arange(40)[None, :] * 6 + np.arange(30)[:, None] * 2) % 256).astype(np.uint8))
for f in filters:
    for s in [(13, 11), (97, 61), (40, 29), (39, 30)]:
        run("grad %s %s" % (f.name, s), lambda: grad.resize(s, f))

# boxes (float boxes are C floats in Pillow)
rgb = imgs["RGB"]
for f in filters:
    for box in [(2, 3, 20, 15), (0.5, 1.25, 17.75, 16.5), (5, 5, 10, 10), (0, 0, 23, 17), (3, 2, 13, 9)]:
        run("box %s %s" % (f.name, box), lambda: rgb.resize((9, 6), f, box=box))
run("box crop path", lambda: rgb.resize((10, 7), R.BILINEAR, box=(3, 2, 13, 9)))
for bad in [(-1, 0, 5, 5), (0, 0, 30, 5), (5, 5, 2, 9)]:
    run("bad box %s" % (bad,), lambda: rgb.resize((4, 4), R.BILINEAR, box=bad))
run("zero size", lambda: rgb.resize((0, 4)))
run("bad filter", lambda: rgb.resize((4, 4), 9))
run("bad gap", lambda: rgb.resize((4, 4), R.BILINEAR, reducing_gap=0.5))

# reducing_gap and reduce
big = Image.fromarray(arr(61, 83, 3, seed=5))
biga = Image.fromarray(arr(61, 83, 4, seed=6))
for gap in [1.0, 2.0, 3.0]:
    for f in [R.BILINEAR, R.BICUBIC, R.LANCZOS]:
        run("gap %s %s" % (gap, f.name), lambda: big.resize((10, 7), f, reducing_gap=gap))
    run("gap RGBA %s" % gap, lambda: biga.resize((10, 7), R.BICUBIC, reducing_gap=gap))
for factor in [2, 3, 4, 5, 7, (1, 2), (2, 1), (3, 1), (1, 3), (1, 5), (6, 1), (2, 3), (4, 4), (5, 5), (3, 3)]:
    run("reduce %s" % (factor,), lambda: big.reduce(factor))
    run("reduce L %s" % (factor,), lambda: imgs["L"].reduce(factor))
run("reduce RGBA 3", lambda: biga.reduce(3))
run("reduce LA 2", lambda: imgs["LA"].reduce(2))
run("reduce box", lambda: big.reduce(3, box=(4, 5, 40, 33)))
run("reduce 1", lambda: big.reduce(1))
run("reduce P", lambda: Image.open("data/p4.png").reduce(2))
run("reduce bad", lambda: big.reduce(0))

# 1 and P: always NEAREST
one = Image.fromarray(arr(17, 23, seed=7) > 120)
pim = Image.open("data/p8.png")
for f in [R.NEAREST, R.BILINEAR, R.LANCZOS]:
    run("1 %s" % f.name, lambda: one.resize((31, 9), f))
    run("P %s" % f.name, lambda: pim.resize((13, 5), f).convert("RGB"))
    run("P idx %s" % f.name, lambda: pim.resize((13, 5), f))

# 16-bit gray
l16 = Image.fromarray(arr(13, 17, seed=8)).convert("RGB").convert("L")
w16 = Image.open("data/l16.png")
for f in filters:
    for s in [(3, 2), (9, 11), (4, 5)]:
        run("I;16 %s %s" % (f.name, s), lambda: w16.resize(s, f))

# a tall image (Pillow's two-step path)
tall = Image.fromarray(arr(250, 2, 3, seed=9))
for f in [R.NEAREST, R.BILINEAR, R.BICUBIC]:
    run("tall %s" % f.name, lambda: tall.resize((3, 40), f))

# thumbnail: in place, aspect kept
for size in [(10, 10), (40, 5), (5, 40), (100, 100), (30, 21.7), (1, 1)]:
    for src in [big, biga, imgs["L"], one, pim]:
        t = src.copy()
        r = case("thumb", lambda: t.thumbnail(size))
        run("thumbnail %s %s" % (src.mode, size), lambda: t)
t = big.copy()
t.thumbnail((20, 20), Image.Resampling.LANCZOS, reducing_gap=None)
run("thumbnail no gap", lambda: t)
t = w16.copy()
case("thumbnail I;16", lambda: t.thumbnail((2, 2)))

# an empty image: zeros (NEAREST and the filters)
for m in ["L", "1", "I;16", "RGB", "RGBA", "LA"]:
    for size in [(0, 0), (0, 3), (3, 0)]:
        for f in [R.NEAREST, R.BILINEAR, R.LANCZOS]:
            run("resize empty %s %s %s" % (m, size, f.name), lambda: Image.new(m, size).resize((2, 3), f))
