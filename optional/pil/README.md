# @sagebrush/pil

Sagebrush's PIL: a minimal subset of Pillow 12.3.0's `PIL.Image`, `PIL.ImageDraw` and `PIL.ImageFont`, so that `from PIL import Image, ImageDraw` works for the common notebook uses. What is here gives Pillow's results, pixel for pixel; what isn't raises `NotImplementedError` ("... is not in Sagebrush yet"), never a different answer. `PIL.__version__` and `importlib.metadata.version("pillow")` give the package's own version, 0.1.0, as with Sagebrush's other optional packages. Parts are ported from Pillow (MIT-CMU licence, HPND): NOTICE.md.

## The subset

- **Files:** `Image.open(path or binary file object)` reads PNG files: modes 1, L, LA, RGB, RGBA, P (palette) and I;16 (16-bit gray), 16-bit color (high bytes kept) and 2- and 4-bit gray (scaled to 8 bits), as Pillow opens them; `format`, `format_description`, `filename` and `info` (text chunks, `dpi`, `aspect`, `gamma`, `srgb`, `chromaticity`, `icc_profile`, `exif`, `transparency`, `interlace`). The pixels are decoded by Sagebrush's own PNG decoder (the one behind `matplotlib.image.imread`). `im.save(path or file object, format=None)` writes PNG, with the `transparency`, `dpi`, `icc_profile` (and the profile in `info`, as Pillow), `compress_level` and `optimize` options; Sagebrush's zlib writes stored (uncompressed) blocks, so `compress_level` and `optimize` are checked as Pillow checks them but the file is the same size whatever they are. Pillow's limits hold: `Image.MAX_IMAGE_PIXELS` (for `open` and `crop`; `None` for none) and the PNG text limits (a compressed text or ICC chunk of at most 1 MiB, 64 MiB of text in all).
- **Making images:** `Image.new(mode, size, color)` (ints, tuples and CSS color strings, with Pillow's rules), `Image.fromarray(array)` (uint8 (h, w) L, (h, w, 2) LA, (h, w, 3) RGB, (h, w, 4) RGBA; bool (h, w) mode 1; as Pillow, an L or RGBA image of a C-contiguous array is read-only and shows changes to the array until the image is written to), `Image.frombytes` (a bytes-like object; also with the raw decoder's stride and ystep, `frombytes(mode, size, data, "raw", mode, stride, ystep)`), `Image.merge`.
- **NumPy:** `np.asarray(im)` and `np.array(im)` give Pillow's shapes and dtypes (bool for 1, uint16 for I;16), `np.asarray` read-only as with Pillow.
- **Methods:** `size`, `width`, `height`, `mode`, `info`, `convert` (between 1, L, LA, RGB and RGBA, and from P and I;16: Pillow's ITU-R 601-2 luma, Floyd-Steinberg dithering, transparency to alpha), `resize` (NEAREST, BOX, BILINEAR, HAMMING, BICUBIC, LANCZOS; boxes; `reducing_gap`), `reduce`, `thumbnail`, `crop`, `copy`, `transpose` (all seven), `rotate` by multiples of 90 degrees, `getpixel`, `putpixel`, `load()` (`px[x, y]`), `split`, `getchannel`, `getbands`, `tobytes` (also `tobytes("raw", mode, stride, ystep)`: rows padded to `stride` bytes, bottom to top for a negative `ystep`), `close`, the context manager, `==`; the notebook shows an image as PNG (`_repr_png_`), and `show()` displays it.
- **Constants:** `Image.Resampling`, `Image.Transpose`, `Image.Dither`, `Image.Transform`, `Image.Palette`, `Image.Quantize` and their members as module constants (`Image.NEAREST`, `Image.FLIP_LEFT_RIGHT`, ...).
- **`PIL.ImageColor`:** `getrgb`, `getcolor`, `colormap`.
- **`PIL.ImageDraw`:** `Draw(im)` for modes 1, L, LA, RGB, RGBA and I;16, and `Draw(im, "RGBA")` on an RGB image (blending), with `point`, `line` (any `width`; `joint="curve"` up to width 4, where Pillow draws no joints), `rectangle`, `ellipse`, `circle`, `polygon` (wide outlines too), `bitmap` (mode 1), `text` and `multiline_text` (`spacing`, `align`, `anchor`, `stroke_width`/`stroke_fill`, str or bytes), `textlength`, `textbbox`, `multiline_textbbox`, the `fill` and `font` attributes. Pixel for pixel as Pillow draws, its rounding and its errors (coordinates, box order, inks, C int ranges) included, and C's int arithmetic where it wraps (huge coordinates and widths); a drawing object keeps drawing on the pixels it was made on, as Pillow's keeps its image core.
- **`PIL.ImageFont`:** the bitmap font: `load_default_imagefont()` (Pillow's courB08, with its glyphs, `getbbox` and `getlength`), and `load_default()`, which gives that font too (Pillow's, with FreeType, is TrueType: known.json).

## Refusals

`NotImplementedError` naming what is missing:

- other file formats (JPEG, GIF, BMP, TIFF, WebP, PPM, TGA, ...) for `open` and `save` (`open` names the format Pillow would read, from Pillow's own tests of a file's first bytes), animated PNG, PNG images over 16384 pixels on a side or 16777216 in all (the limit of Sagebrush's PNG decoder), and the save options `pnginfo`, `exif`, `save_all`;
- modes other than the seven above (`new`, `convert`, `fromarray` of int, uint16 or float arrays, which Pillow makes I or F images of);
- `convert` with a matrix, or to P, I, F, CMYK, YCbCr, HSV, LAB;
- `rotate` by other angles, with `center` or `translate`, or by 90 or 270 degrees of a non-square image without `expand=True`;
- for a P image whose palette repeats a color the image uses: `getpixel`, `np.asarray`, `tobytes`, `save`, and `==` except between copies of one file's pixels (its indices can't be told apart; `convert` works, unless `info["transparency"]` now gives the repeats different alpha; the notebook shows its colors); `im.palette`;
- in `ImageDraw`: `arc`, `chord`, `pieslice`, `rounded_rectangle`, `regular_polygon`, `shape`, `floodfill`, `line` with `joint="curve"` wider than 4 (its joints are pie slices), mode P images, a mode L `bitmap`, coordinates as a NumPy array, `embedded_color`, and a sloped line of 2**30 pixels or more whose C int arithmetic wraps on the image (Pillow's own result there comes from the overflow); in `ImageFont`: TrueType and other font files (`truetype`, `load`, `FreeTypeFont`), `load_default(size)` and `font_size`, and `getmask`;
- Pillow's other `Image` methods (`filter`, `paste`, `point`, `getdata`, `histogram`, `quantize`, `transform`, `putalpha`, ...) and module functions (`blend`, `composite`, `frombuffer`, ...), and its other modules (`ImageOps`, `ImageFilter`, `ImageEnhance`, `ImageChops`, ...). A name Pillow doesn't have raises `AttributeError`, as there.

known.json lists the accepted differences (the bytes of a saved file; the file read at once; `show()`; the default font).

## Tests

`tests/test_*.py` run under the built CLI with the package set (`node scripts/optional-packages.mjs test --pkgset ...`), each compared with its `.out`:

- `test_open.py`, `test_convert.py`, `test_resize.py`, `test_image.py`, `test_save.py`, `test_draw.py`: their `.out` is Pillow 12.3.0's output (CPython 3.14, NumPy 2.5.1), recorded with `cd tests && python3 -I -c 'import runpy, sys; sys.path.insert(0, "."); runpy.run_path("test_X.py", run_name="__main__")' > test_X.out`. They compare every pixel (a digest of each image's array), the modes, sizes and `info`, and the errors.
- `test_refusals.py`: the refusals above, Sagebrush's own output.

`tests/data/` holds the files they open, written by Pillow 12.3.0 (`cd tests && python3 -I gen-data.py`). After changing a file under `py/`, run `python3 -I optional/pil/tests/gen-manifest.py optional/pil` to update `sagebrush.json`.
