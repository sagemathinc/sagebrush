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


def _args(what, encoding, errors):
    # (the clinic's order: encoding's type, then errors's, then the codec looked up; None named as CPython names it)
    for arg, v in (("encoding", encoding), ("errors", errors)):
        if not issubclass(type(v), str):
            raise TypeError(f"{what}() argument '{arg}' must be str, not {'None' if v is None else type(v).__name__}")
    return _codec_name(encoding, what)


def encode(obj, encoding="utf-8", errors="strict"):
    name = _args("encode", encoding, errors)
    # (the object's real type: a __class__ claiming str is not one)
    if not issubclass(type(obj), str):
        fn = _ENCODER.get(name, name.replace("-", "_"))
        raise TypeError(f"{fn}_encode() argument 1 must be str, not {type(obj).__name__}")
    return str.encode(obj, encoding, errors)


def decode(obj, encoding="utf-8", errors="strict"):
    name = _args("decode", encoding, errors)
    if name == "raw-unicode-escape" and issubclass(type(obj), str):
        # (its C decoder takes a str too, as its UTF-8 bytes)
        obj = str.encode(obj, "utf-8")
    elif name == "utf-8-sig":
        # (its decoder, CPython's encodings.utf_8_sig.decode, slices the input itself: the BOM is what the
        # object's own first three items compare equal to, an array's or a signed view's items never b'\xef\xbb\xbf')
        if obj[:3] == b"\xef\xbb\xbf":
            obj = obj[3:]
        name = encoding = "utf-8"
    try:
        data = memoryview(obj)
    except TypeError:
        raise TypeError(f"a bytes-like object is required, not '{type(obj).__name__}'") from None
    if not data.c_contiguous:
        raise BufferError("memoryview: underlying buffer is not C-contiguous")
    return bytes(data).decode(encoding, errors)
