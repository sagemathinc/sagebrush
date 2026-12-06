# Third-party notices: @sagebrush/pil

## Pillow 12.3.0 (MIT-CMU licence, HPND)

Parts of this package are ported from Pillow 12.3.0 (https://github.com/python-pillow/Pillow, tag 12.3.0), Copyright © 1997-2011 by Secret Labs AB, Copyright © 1995-2011 by Fredrik Lundh and contributors, Copyright © 2010 by Jeffrey 'Alex' Clark and contributors. Its licence is shipped with the package as `py/PIL/_pil_license.py`, whose docstring is Pillow's LICENSE verbatim. The ported parts are:

- **`py/PIL/_pil_resample.py`:** resizing and reducing, from:
  - `src/libImaging/Resample.c`: the filters (box, bilinear, Hamming, bicubic, Lanczos), `precompute_coeffs`, `normalize_coeffs_8bpc`, the 8- and 16-bit horizontal and vertical passes and `ImagingResampleInner`;
  - `src/libImaging/Geometry.c`: `ImagingScaleAffine`, `ImagingGenericTransform` with `affine_transform` and the nearest filters (the NEAREST resize);
  - `src/libImaging/Reduce.c`: `ImagingReduce`, its block sums, `division_UINT32` and `ImagingReduceCorners`;
  - `src/_imaging.c`: the box checks of `_resize` and `_reduce`.
- **`py/PIL/Image.py`:** the Image class and module functions, from:
  - `src/PIL/Image.py`: `convert`'s transparency handling, `resize` (premultiplied alpha, `reducing_gap`, the tall-image path), `_get_safe_box`, `reduce`, `thumbnail`'s size rounding, `rotate`'s quarter-turn paths, `crop` and `_crop`, `_decompression_bomb_check`, `new`, `fromarray`'s type map and errors (and `frombuffer`'s shared memory for L and RGBA), `putpixel`'s `_ensure_mutable`, `merge`, `open`'s `_open_core` (the formats in order), `save`'s format detection, the enums and constants;
  - the image plugins' file format tests (`_accept` in `src/PIL/*ImagePlugin.py`), `TgaImagePlugin`'s header checks and `CurImagePlugin`'s cursor count, so that `Image.open` names the format Pillow would read;
  - `src/libImaging/Convert.c`: the mode converters (`rgb2l`, `rgb2bit`, `l2bit`, `bit2l`, `bit2rgb`, `la2l`, `la2rgb`, `rgb2la`, `rgba2la`, `rgbA2rgba`, `rgba2rgbA`, `lA2la`, `la2lA`, `I16L_L`, the palette converters), `tobilevel` (Floyd-Steinberg dithering) and `ImagingConvertTransparent` / `rgbT2a`;
  - `src/libImaging/ImagingUtils.h`: `MULDIV255`, `CLIP8`;
  - `src/_imaging.c`: `getink`, `_getxy`, `getpixel` and `_putpixel` (the pixel value and coordinate rules and their errors), the argument forms of `_resize`, `_reduce`, `getband` and the zip encoder's configuration, and the pixel access object's read-only rule;
  - `src/libImaging/Bands.c`: `ImagingMerge` and `ImagingGetBand` (which bands they take).
- **`py/PIL/_pil_png.py`:** which PNG chunks set which `info` keys, the transparency chunk rules and the iCCP chunk written on saving, from `src/PIL/PngImagePlugin.py` (`chunk_*`, `iTXt`, `_safe_zlib_decompress`, `MAX_TEXT_CHUNK`, `MAX_TEXT_MEMORY` and `check_text_memory`, `_save`'s palette size, transparency and ICC profile).
- **`py/PIL/ImageColor.py`:** `getrgb`, `getcolor` and the color table, from `src/PIL/ImageColor.py`.

**Names:** `py/PIL/_pil_names.py` lists Pillow 12.3.0's public names (from `dir()` on Pillow 12.3.0) that this package doesn't have, so that using one raises NotImplementedError rather than AttributeError.

**Not from Pillow:** the PNG encoder in `py/PIL/_pil_png.py` (a plain one: unfiltered rows, zlib), and the pixel decoding, which is Sagebrush's own PNG decoder (`matplotlib.image.imread`).
