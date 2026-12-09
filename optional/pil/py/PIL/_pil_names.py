"""Pillow 12.3.0's public names that Sagebrush's PIL doesn't have yet (from
dir() on Pillow 12.3.0): using one raises NotImplementedError rather than
AttributeError."""

# PIL.Image's module-level names
IMAGE_MODULE = frozenset([
    "DECODERS", "DEFAULT_STRATEGY", "DecoderInput", "DeferredError", "ENCODERS", "EXTENSION",
    "Exif", "ExifTags", "FILTERED", "FIXED", "HUFFMAN_ONLY", "ID", "ImageMode", "ImagePointHandler",
    "ImagePointTransform", "ImageTransformHandler", "MIME", "OPEN",
    "RLE", "SAVE", "SAVE_ALL",
    "TiffTags", "WARN_POSSIBLE_FORMATS", "alpha_composite",
    "blend", "composite", "core",
    "effect_mandelbrot", "effect_noise", "eval", "fromarrow", "frombuffer", "fromqimage",
    "fromqpixmap", "init", "linear_gradient",
    "preinit", "radial_gradient", "register_decoder",
    "register_encoder", "register_extension", "register_extensions", "register_mime", "register_open",
    "register_save", "register_save_all",
])

# the attributes and methods of PIL.Image.Image (and of an opened PNG image)
IMAGE_ATTRS = frozenset([
    "alpha_composite", "apply_transparency", "decoderconfig", "decodermaxblock", "draft", "effect_spread",
    "encoderconfig", "encoderinfo", "entropy", "filter", "fp", "frombytes", "get_child_images",
    "get_flattened_data", "getbbox", "getcolors", "getdata", "getexif", "getextrema", "getim", "getpalette",
    "getprojection", "getxmp", "has_transparency_data", "histogram", "im", "load_end", "load_prepare",
    "load_read", "map", "paste", "point", "putalpha", "putdata", "putpalette", "quantize", "remap_palette",
    "text", "tile", "tobitmap", "toqimage", "toqpixmap", "transform",
])
