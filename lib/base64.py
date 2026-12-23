"""base64 as CPython 3.14's module (base 32 and base 85, its own code, are in _base64_more), over the native binascii."""

import binascii

__all__ = ["b64encode", "b64decode", "standard_b64encode", "standard_b64decode",
           "urlsafe_b64encode", "urlsafe_b64decode", "b16encode", "b16decode",
           "b32encode", "b32decode", "b32hexencode", "b32hexdecode",
           "a85encode", "a85decode", "b85encode", "b85decode", "z85encode", "z85decode",
           "encode", "decode", "encodebytes", "decodebytes"]

bytes_types = (bytes, bytearray)

# (the base-32 and base-85 functions, which no start uses, in _base64_more: imported at the first use of one)
_ON_DEMAND = ("b32encode", "b32decode", "b32hexencode", "b32hexdecode", "a85encode", "a85decode", "b85encode", "b85decode",
              "z85encode", "z85decode", "_b32alphabet", "_b32hexalphabet", "_b85alphabet", "_z85alphabet")
_unbound = _ON_DEMAND


def __getattr__(name):
    global _unbound
    if name in _unbound:
        import _base64_more as m
        # (all of them bound, once: one deleted afterwards stays deleted, as in CPython)
        g = globals()
        for n in _ON_DEMAND:
            g.setdefault(n, getattr(m, n))
        _unbound = ()
        return g[name]
    raise AttributeError(f"module 'base64' has no attribute {name!r}", name=name)


def __dir__():
    return sorted({*globals(), *_unbound})


def _data(s):
    """a decoder's argument: bytes, any buffer, or a str of ASCII characters"""
    if isinstance(s, str):
        try:
            return s.encode("ascii")
        except UnicodeEncodeError:
            raise ValueError("string argument should contain only ASCII characters")
    if isinstance(s, (bytes, bytearray)):
        return s
    try:
        with memoryview(s) as m:
            return m.tobytes()
    except TypeError:
        raise TypeError("argument should be a bytes-like object or ASCII string, not %r" % type(s).__name__) from None


def b64encode(s, altchars=None):
    r = binascii.b2a_base64(s, newline=False)
    if altchars is not None:
        assert len(altchars) == 2, repr(altchars)
        return r.translate(bytes.maketrans(b"+/", altchars))
    return r


def b64decode(s, altchars=None, validate=False):
    s = _data(s)
    if altchars is not None:
        altchars = _data(altchars)
        assert len(altchars) == 2, repr(altchars)
        s = s.translate(bytes.maketrans(altchars, b"+/"))
    return binascii.a2b_base64(s, strict_mode=validate)


def standard_b64encode(s):
    return b64encode(s)


def standard_b64decode(s):
    return b64decode(s)


def urlsafe_b64encode(s):
    return b64encode(s, b"-_")


def urlsafe_b64decode(s):
    return b64decode(_data(s).translate(bytes.maketrans(b"-_", b"+/")))


def b16encode(s):
    return binascii.hexlify(s).upper()


def b16decode(s, casefold=False):
    s = _data(s)
    if casefold:
        s = s.upper()
    if s.translate(None, delete=b"0123456789ABCDEF"):
        raise binascii.Error("Non-base16 digit found")
    return binascii.unhexlify(s)


MAXLINESIZE = 76 # Excluding the CRLF
MAXBINSIZE = (MAXLINESIZE//4)*3

def encode(input, output):
    """Encode a file; input and output are binary files."""
    while s := input.read(MAXBINSIZE):
        while len(s) < MAXBINSIZE and (ns := input.read(MAXBINSIZE-len(s))):
            s += ns
        line = binascii.b2a_base64(s)
        output.write(line)


def decode(input, output):
    """Decode a file; input and output are binary files."""
    while line := input.readline():
        s = binascii.a2b_base64(line)
        output.write(s)


def _check_bytes(s):
    try:
        m = memoryview(s)
    except TypeError as err:
        raise TypeError("expected bytes-like object, not %s" % type(s).__name__) from err
    with m:
        if m.format not in ("c", "b", "B"):
            raise TypeError("expected single byte elements, not %r from %s" % (m.format, type(s).__name__))
        if m.ndim != 1:
            raise TypeError("expected 1-D data, not %d-D data from %s" % (m.ndim, type(s).__name__))


def encodebytes(s):
    _check_bytes(s)
    return b"".join([binascii.b2a_base64(s[i:i + 57]) for i in range(0, len(s), 57)])


def decodebytes(s):
    _check_bytes(s)
    return binascii.a2b_base64(s)
