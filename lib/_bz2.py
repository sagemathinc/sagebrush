"""_bz2, CPython's C module (Modules/_bz2module.c, over libbzip2): not here yet. bz2 imports (its BZ2File, open,
compress and decompress are CPython's, lib/bz2.py), and making a BZ2Compressor or a BZ2Decompressor, which each of
them does before it compresses or decompresses anything, raises NotImplementedError. (BZ2File opens its file
first, as CPython's does.)"""

__all__ = ["BZ2Compressor", "BZ2Decompressor"]


def _not_yet(what):
    raise NotImplementedError(f"bz2 {what} is not supported yet in Sagebrush")


class BZ2Compressor:
    """Create a compressor object for compressing data incrementally."""

    def __new__(cls, *args, **kwargs):
        _not_yet("compression")


class BZ2Decompressor:
    """Create a decompressor object for decompressing data incrementally."""

    def __new__(cls, *args, **kwargs):
        _not_yet("decompression")


BZ2Compressor.__module__ = BZ2Decompressor.__module__ = "_bz2"
