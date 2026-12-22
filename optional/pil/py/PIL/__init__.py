"""PIL in Sagebrush: a minimal subset of Pillow 12.3.0 (the Python Imaging
Library fork, https://python-pillow.github.io), so that ``from PIL import
Image`` works for the common notebook uses: PNG files in and out, images from
and to NumPy arrays, mode conversion, resizing, cropping, flips and quarter
turns, single pixels.

What is here behaves as Pillow 12.3.0 does (its tests compare with Pillow's
own output); what isn't raises NotImplementedError ("... is not in Sagebrush
yet") rather than giving a different answer.  ``PIL.__version__`` is this
package's own version, as with Sagebrush's other optional packages.

Parts are ported from Pillow 12.3.0 (HPND / MIT-CMU licence): see
``PIL._pil_license`` and the package's NOTICE.md.
"""

__version__ = "0.1.0"


class UnidentifiedImageError(OSError):
    """Raised by Image.open when the image can't be identified (Pillow's)."""


# Pillow's other modules: not in Sagebrush yet.
_pil_absent = frozenset([
    "AvifImagePlugin", "BdfFontFile", "BlpImagePlugin", "BmpImagePlugin", "BufrStubImagePlugin",
    "ContainerIO", "CurImagePlugin", "DcxImagePlugin", "DdsImagePlugin", "EpsImagePlugin", "ExifTags",
    "FitsImagePlugin", "FliImagePlugin", "FontFile", "FpxImagePlugin", "FtexImagePlugin", "GbrImagePlugin",
    "GdImageFile", "GifImagePlugin", "GimpGradientFile", "GimpPaletteFile", "GribStubImagePlugin",
    "Hdf5StubImagePlugin", "IcnsImagePlugin", "IcoImagePlugin", "ImImagePlugin", "ImageChops", "ImageCms",
    "ImageDraw2", "ImageEnhance", "ImageFile", "ImageFilter", "ImageGrab",
    "ImageMath", "ImageMode", "ImageMorph", "ImageOps", "ImagePalette", "ImagePath", "ImageQt",
    "ImageSequence", "ImageShow", "ImageStat", "ImageText", "ImageTk", "ImageTransform", "ImageWin",
    "ImtImagePlugin", "IptcImagePlugin", "Jpeg2KImagePlugin", "JpegImagePlugin", "JpegPresets",
    "McIdasImagePlugin", "MicImagePlugin", "MpegImagePlugin", "MpoImagePlugin", "MspImagePlugin", "PSDraw",
    "PaletteFile", "PalmImagePlugin", "PcdImagePlugin", "PcfFontFile", "PcxImagePlugin", "PdfImagePlugin",
    "PdfParser", "PixarImagePlugin", "PngImagePlugin", "PpmImagePlugin", "PsdImagePlugin", "QoiImagePlugin",
    "SgiImagePlugin", "SpiderImagePlugin", "SunImagePlugin", "TarIO", "TgaImagePlugin", "TiffImagePlugin",
    "TiffTags", "WalImageFile", "WebPImagePlugin", "WmfImagePlugin", "XVThumbImagePlugin", "XbmImagePlugin",
    "XpmImagePlugin", "features", "report",
])


def __getattr__(name):
    # (Image, ImageColor, ImageDraw and ImageFont are submodules: imported by their full names, so
    # the import system binds them here and this function isn't asked again)
    if name == "Image":
        import PIL.Image
        return PIL.Image
    if name == "ImageColor":
        import PIL.ImageColor
        return PIL.ImageColor
    if name == "ImageDraw":
        import PIL.ImageDraw
        return PIL.ImageDraw
    if name == "ImageFont":
        import PIL.ImageFont
        return PIL.ImageFont
    if name in _pil_absent:
        raise NotImplementedError("PIL.%s is not in Sagebrush yet (Sagebrush's PIL has PIL.Image, "
                                  "PIL.ImageColor, PIL.ImageDraw and PIL.ImageFont)" % name)
    raise AttributeError("module 'PIL' has no attribute %r" % name)
