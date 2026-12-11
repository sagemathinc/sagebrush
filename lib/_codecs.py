# Sagebrush: _codecs, CPython's C codecs module, for its encode and decode
# (lib/codecs.py imports them, as CPython's codecs.py does), so that what
# names them, a protocol 2 pickle of bytes, names _codecs.encode, as
# CPython's: such a pickle loads in either.
#
# As CPython's codecs.encode and codecs.decode, they call the codec, not the
# argument's own method: a str subclass's encode() or a bytes subclass's
# decode() override isn't consulted, and an argument of the wrong type is
# refused with the codec function's message.

from _unicodecs import codec_name as _codec_name

# (the C function a codec's encoder is, as CPython names it in its messages)
_ENCODER = {"utf-8-sig": "utf_8", "cp1252": "charmap"}


def encode(obj, encoding="utf-8", errors="strict"):
    name = _codec_name(encoding, "encode")
    if not isinstance(obj, str):
        fn = _ENCODER.get(name, name.replace("-", "_"))
        raise TypeError(f"{fn}_encode() argument 1 must be str, not {type(obj).__name__}")
    return str.encode(obj, encoding, errors)


def decode(obj, encoding="utf-8", errors="strict"):
    name = _codec_name(encoding, "decode")
    if name == "raw-unicode-escape" and isinstance(obj, str):
        # (its C decoder takes a str too, as its UTF-8 bytes)
        obj = str.encode(obj, "utf-8")
    elif name == "utf-8-sig" and not hasattr(type(obj), "__getitem__"):
        # (its decoder, written in Python, first slices the input)
        raise TypeError(f"'{type(obj).__name__}' object is not subscriptable")
    try:
        data = memoryview(obj)
    except TypeError:
        raise TypeError(f"a bytes-like object is required, not '{type(obj).__name__}'") from None
    return bytes(data).decode(encoding, errors)
