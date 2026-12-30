"""A small codecs module: BOM constants, encode/decode, lookup, open."""

BOM_UTF8 = b"\xef\xbb\xbf"
BOM_LE = BOM_UTF16_LE = b"\xff\xfe"
BOM_BE = BOM_UTF16_BE = b"\xfe\xff"
BOM_UTF32_LE = b"\xff\xfe\x00\x00"
BOM_UTF32_BE = b"\x00\x00\xfe\xff"
BOM = BOM_UTF16 = BOM_UTF16_LE
BOM_UTF32 = BOM_UTF32_LE


# (_codecs's, as CPython's: a pickle names _codecs.encode)
import _fs
from _codecs import encode, decode


def __getattr__(name):
    if name in ("StreamReader", "StreamWriter", "StreamReaderWriter", "getreader", "getwriter"):
        import _codecs_stream
        return getattr(_codecs_stream, name)
    if name == "escape_decode":
        raise NotImplementedError("codecs.escape_decode is unavailable")
    raise AttributeError(f"module 'codecs' has no attribute {name!r}")


def open(filename, mode="r", encoding=None, errors="strict", buffering=-1):
    """Open an encoded file (deprecated since Python 3.14: use open()). As CPython's: the file is opened in binary
    mode first (so a missing file, a bad mode or truncation comes before the encoding's check), and a
    StreamReaderWriter over it reads and writes text in the encoding, its bytes as they are (no newline translation);
    without an encoding, the file itself."""
    import builtins
    import warnings
    warnings.warn("codecs.open() is deprecated. Use open() instead.", DeprecationWarning, stacklevel=2)
    if encoding is not None and "b" not in mode:
        mode = mode + "b"
    # (the mode as CPython's open() checks it, in its order and words)
    modes = set(mode)
    if modes - set("axrwb+t") or len(mode) > len(modes):
        raise ValueError("invalid mode: %r" % mode)
    if "t" in modes and "b" in modes:
        raise ValueError("can't have text and binary mode at once")
    kinds = sum(c in modes for c in "xrwa")
    if kinds > 1:
        raise ValueError("must have exactly one of create/read/write/append mode")
    if kinds == 0:
        raise ValueError("Must have exactly one of create/read/write/append mode and at most one plus")
    file = builtins.open(filename, mode, buffering)
    if encoding is None:
        return file
    try:
        from _codecs_stream import StreamReaderWriter, _stream
        f = StreamReaderWriter(file, *_stream(encoding), errors)
        f.encoding = encoding
        return f
    except BaseException:
        file.close()
        raise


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
                     lambda b, errors="strict": _decoded(_fs.buffer_bytes(b), name, errors), name=name)


def _decoded(b, name, errors):
    return b.decode(name, errors), len(b)
