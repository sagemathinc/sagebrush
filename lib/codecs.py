"""A small codecs module: BOM constants, encode/decode, lookup, open."""

BOM_UTF8 = b"\xef\xbb\xbf"
BOM_LE = BOM_UTF16_LE = b"\xff\xfe"
BOM_BE = BOM_UTF16_BE = b"\xfe\xff"
BOM_UTF32_LE = b"\xff\xfe\x00\x00"
BOM_UTF32_BE = b"\x00\x00\xfe\xff"
BOM = BOM_UTF16 = BOM_UTF16_LE
BOM_UTF32 = BOM_UTF32_LE


# (_codecs's, as CPython's: a pickle names _codecs.encode)
from _codecs import encode, decode


def __getattr__(name):
    if name == "escape_decode":
        raise NotImplementedError("codecs.escape_decode is unavailable")
    raise AttributeError(f"module 'codecs' has no attribute {name!r}")


def open(filename, mode="r", encoding=None, errors="strict", buffering=-1):
    """Open an encoded file (deprecated since Python 3.14: use open()). With an encoding, the file is read and written
    as text in it, its bytes as they are (no newline translation, as CPython's StreamReaderWriter over the file opened
    in binary mode); without one, the built-in open() of the file."""
    import builtins
    import warnings
    warnings.warn("codecs.open() is deprecated. Use open() instead.", DeprecationWarning, stacklevel=2)
    if encoding is None:
        return builtins.open(filename, mode, buffering)
    lookup(encoding)
    return builtins.open(filename, mode.replace("b", ""), buffering, encoding=encoding, errors=errors, newline="")


class CodecInfo(tuple):
    def __new__(cls, encode, decode, name=None, **kw):
        self = tuple.__new__(cls, (encode, decode, None, None))
        self.name = name
        self.encode = encode
        self.decode = decode
        return self


def lookup(encoding):
    name = encoding.lower().replace("_", "-")
    if name in ("utf8", "utf-8", "u8"):
        name = "utf-8"
    elif name in ("ascii", "us-ascii"):
        name = "ascii"
    elif name in ("latin1", "latin-1", "iso-8859-1", "iso8859-1", "l1"):
        name = "latin-1"
    else:
        raise LookupError("unknown encoding: " + encoding)
    return CodecInfo(lambda s, errors="strict": (s.encode(name, errors), len(s)),
                     lambda b, errors="strict": (bytes(b).decode(name, errors), len(b)), name=name)
