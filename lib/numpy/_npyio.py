"""NumPy's text and binary file I/O: loadtxt, genfromtxt, savetxt, fromstring,
fromfile and ndarray.tofile, as NumPy 2.5's (numpy/lib/_npyio_impl.py and
numpy/lib/_iotools.py, BSD; their C text reader and fromstr/scan functions
ported).  numpy's __getattr__ imports this module on first use, so that
importing numpy doesn't load it.

What Sagebrush's numpy doesn't have is refused in words: structured and
masked arrays (names=, a structured dtype, dtype=None with columns of
different types, usemask=True), big-endian dtypes, float16, bytes ('S')
arrays, and bzip2 or xz compressed files.
"""
import contextlib
import functools
import io
import itertools
import operator
import os
import re
import warnings

import numpy as np


def _public(f):
    f.__module__ = "numpy"
    return f


# ------------------------------------------------------------------ shared

_GO = object()


def _like(name, func, like, args, kwargs):
    """like=: the array function protocol's dispatch, as NumPy's for its array
    creation functions; _GO when the call is numpy's own."""
    if isinstance(like, np.ndarray):
        return _GO
    f = getattr(type(like), "__array_function__", None)
    if f is None:
        raise TypeError("The `like` argument must be an array-like that implements the `__array_function__` protocol.")
    func = getattr(np, name, func)
    r = f(like, func, (type(like),), args, kwargs)
    if r is NotImplemented:
        raise TypeError("no implementation found for 'numpy.%s' on types that implement __array_function__: [%r]" % (name, type(like)))
    return r


def _native(dtype):
    """(dtype, refusal): Sagebrush's arrays are native, little-endian, so an
    explicit big-endian multi-byte dtype is refused, never read as native.
    The reading goes on in the native dtype, so that the data's own errors
    come first, as NumPy's; the refusal is raised where the array would be."""
    if isinstance(dtype, str) and dtype[:1] in (">", "!") and len(dtype) > 1:
        if np.dtype(dtype[1:]).itemsize > 1:
            return dtype[1:], NotImplementedError("non-native byte order dtype '%s' is not supported yet" % (dtype,))
    return dtype, None


def _int_bounds(data, dtype):
    # (np.array's error for the first Python int its integer dtype can't hold, in C order)
    if dtype.kind in "iu":
        bits = 8 * dtype.itemsize
        lo, hi = (-2**(bits - 1), 2**(bits - 1) - 1) if dtype.kind == "i" else (0, 2**bits - 1)
        # (what a C long holds, or for uint32 and uint64 an unsigned one, or the message is CPython's)
        top = 2**64 if dtype.kind == "u" and bits >= 32 else 2**63
        for row in data:
            for v in (row if isinstance(row, (tuple, list)) else (row,)):
                if type(v) is int and not lo <= v <= hi:
                    if not -2**63 <= v < top:
                        raise OverflowError("Python int too large to convert to C long")
                    raise OverflowError("Python integer %d out of bounds for %s" % (v, dtype))


def _structured(dtype):
    return isinstance(dtype, (list, dict)) or (isinstance(dtype, tuple) and len(dtype) != 2)


def _check_ndmin(ndmin):
    if ndmin not in [0, 1, 2]:
        raise ValueError(f"Illegal value of ndmin keyword: {ndmin}")


def _ensure_ndmin(a, ndmin):
    if a.ndim > ndmin:
        a = np.squeeze(a)
    if a.ndim < ndmin:
        if ndmin == 1:
            a = np.atleast_1d(a)
        elif ndmin == 2:
            a = np.atleast_2d(a).T
    return a


def _check_nonneg_int(value, name="argument"):
    try:
        operator.index(value)
    except TypeError:
        raise TypeError(f"{name} must be an integer") from None
    if value < 0:
        raise ValueError(f"{name} must be nonnegative")


def _is_string_like(obj):
    try:
        obj + ''
    except (TypeError, ValueError):
        return False
    return True


# ------------------------------------------------------------------ files (numpy/lib/_datasource.py's open, for local paths)

class BadGzipFile(OSError):
    """gzip.BadGzipFile, which Sagebrush's standard library doesn't have."""


BadGzipFile.__module__ = "gzip"

_EOF_GZ = "Compressed file ended before the end-of-stream marker was reached"


def _gunzip(data):
    """The decompressed bytes of a gzip file's members, as CPython's gzip
    reader produces them, in pieces: an error (gzip's own) is raised where a
    reader reaches it, so one past what is read is never raised."""
    import struct
    import zlib
    pos, n = 0, len(data)
    while True:
        magic = data[pos:pos + 2]
        if magic == b"":
            return
        if magic != b"\x1f\x8b":
            raise BadGzipFile("Not a gzipped file (%r)" % magic)
        if pos + 10 > n:
            raise EOFError(_EOF_GZ)
        method, flag = data[pos + 2], data[pos + 3]
        if method != 8:
            raise BadGzipFile("Unknown compression method")
        pos += 10
        if flag & 4:
            if pos + 2 > n:
                raise EOFError(_EOF_GZ)
            pos += 2 + struct.unpack("<H", data[pos:pos + 2])[0]
            if pos > n:
                raise EOFError(_EOF_GZ)
        for bit in (8, 16):
            if flag & bit:
                z = data.find(b"\x00", pos)
                pos = n if z < 0 else z + 1
        if flag & 2:
            pos += 2
            if pos > n:
                raise EOFError(_EOF_GZ)
        d = zlib.decompressobj(-15)
        crc, size = 0, 0
        while not d.eof:
            if pos >= n:
                raise EOFError(_EOF_GZ)
            piece = data[pos:pos + 65536]
            out = d.decompress(piece)
            pos += len(piece) - len(d.unused_data)
            if out:
                crc = zlib.crc32(out, crc)
                size += len(out)
                yield out
        if pos + 8 > n:
            raise EOFError(_EOF_GZ)
        want, wsize = struct.unpack("<II", data[pos:pos + 8])
        if want != crc & 0xFFFFFFFF:
            raise BadGzipFile("CRC check failed %s != %s" % (hex(want), hex(crc & 0xFFFFFFFF)))
        if wsize != size & 0xFFFFFFFF:
            raise BadGzipFile("Incorrect length of data produced")
        pos += 8
        # (zero padding between members is skipped)
        while pos < n and data[pos] == 0:
            pos += 1


_ALIASES = {
    "u8": "utf_8", "utf": "utf_8", "utf8": "utf_8", "cp65001": "utf_8", "utf8_ucs2": "utf_8", "utf8_ucs4": "utf_8",
    "u16": "utf_16", "utf16": "utf_16", "utf_16le": "utf_16_le", "utf_16be": "utf_16_be",
    "unicodelittleunmarked": "utf_16_le", "unicodebigunmarked": "utf_16_be",
    "u32": "utf_32", "utf32": "utf_32", "utf_32le": "utf_32_le", "utf_32be": "utf_32_be",
    "latin": "latin_1", "latin1": "latin_1", "l1": "latin_1", "iso8859": "latin_1", "iso8859_1": "latin_1",
    "iso_8859_1": "latin_1", "8859": "latin_1", "cp819": "latin_1", "ibm819": "latin_1",
    "us": "ascii", "us_ascii": "ascii", "646": "ascii", "cp367": "ascii", "ibm367": "ascii",
    "windows_1252": "cp1252", "1252": "cp1252"}


def _codec(encoding):
    """The codec's name (codecs.lookup's, for the codecs read or written in
    pieces here): 'UTF16' and 'utf-16' are utf_16; another name normalized."""
    n = re.sub(r"[^0-9a-z.]+", "_", encoding.lower()).strip("_")
    return _ALIASES.get(n, n)


class _LazyText:
    """A text file read as Python's TextIOWrapper reads one (universal
    newlines), decoding its bytes only as far as they are read, so that an
    undecodable byte or a broken gzip member past what is read isn't an error."""
    # (encodings decoded block by block, 8192 bytes at a time as TextIOWrapper's; any other is decoded whole, at the
    # first read)
    _BLOCKWISE = {"utf_8", "latin_1", "ascii", "cp1252", "utf_8_sig"}
    # (fixed width ones, by their code unit's size; utf-16 and utf-32 need a byte order mark)
    _UNITS = {"utf_16": 2, "utf_16_le": 2, "utf_16_be": 2, "utf_32": 4, "utf_32_le": 4, "utf_32_be": 4}

    def __init__(self, blocks, encoding):
        self.blocks = self._pieces(blocks)
        self.encoding = encoding or "utf-8"
        self.text, self.at, self.cr, self.done = "", 0, False, False
        self.carry, self.first = b"", True
        self.codec = _codec(self.encoding)
        self.whole = self.codec not in self._BLOCKWISE and self.codec not in self._UNITS

    @staticmethod
    def _pieces(blocks):
        for block in blocks:
            for k in range(0, len(block), 8192):
                yield block[k:k + 8192]

    def _unit_decode(self, raw, last):
        # (UTF-16 or UTF-32 in pieces: whole code units, a high surrogate kept for the next piece; a BOM read at the
        # start chooses the byte order, as the utf-16 and utf-32 codecs' own)
        size = self._UNITS[self.codec]
        if self.codec in ("utf_16", "utf_32"):
            if len(raw) < size and not last:
                return "", raw
            bom = raw[:size]
            order = "le"
            if bom in (b"\xff\xfe", b"\xff\xfe\x00\x00"):
                raw = raw[size:]
            elif bom in (b"\xfe\xff", b"\x00\x00\xfe\xff"):
                order, raw = "be", raw[size:]
            else:
                # (Python 3.14's stream decoders: the piece decoded little-endian first, so its own errors come first,
                # then the missing mark refused once a code unit is decoded)
                name = self.codec
                self.codec += "_le"
                text, rest = self._unit_decode(raw, last)
                if len(raw) - len(rest) >= size:
                    raise UnicodeDecodeError(name.replace("_", "-"), raw, 0, size, "Stream does not start with BOM")
                self.codec = name
                return text, rest
            self.codec += "_" + order
        enc = self.codec.replace("_", "-")
        if last:
            return raw.decode(enc), b""
        cut = len(raw) - len(raw) % size
        if size == 2 and cut:
            hi = raw[cut - 2:cut]
            unit = hi[1] if enc.endswith("le") else hi[0]
            if 0xD8 <= unit <= 0xDB:
                cut -= 2
        try:
            return raw[:cut].decode(enc), raw[cut:]
        except UnicodeDecodeError:
            # (a high surrogate before the one kept: the error the next unit shows, as a stream decoder's)
            raw[:len(raw) - len(raw) % size].decode(enc)
            raise

    def _more(self):
        if self.done:
            return False
        if self.whole:
            raw = b"".join(self.blocks)
            text = raw.decode(self.encoding)
            self.done = True
        elif self.codec in self._UNITS:
            block = next(self.blocks, None)
            if block is None:
                self.done = True
            raw, self.carry = self.carry + (block or b""), b""
            text, self.carry = self._unit_decode(raw, block is None)
        else:
            block = next(self.blocks, None)
            enc = self.encoding
            if not self.first and self.codec == "utf_8_sig":
                enc = "utf-8"
            self.first = False
            if block is None:
                raw, self.carry = self.carry, b""
                self.done = True
                text = raw.decode(enc)
            else:
                raw, self.carry = self.carry + block, b""
                try:
                    text = raw.decode(enc)
                except UnicodeDecodeError as e:
                    # (a character cut at the block's end: decoded with the next block)
                    if e.start < len(raw) - 3 or e.reason != "unexpected end of data":
                        raise
                    text, self.carry = raw[:e.start].decode(enc), raw[e.start:]
        if self.cr:
            text = "\r" + text
            self.cr = False
        if not self.done and text.endswith("\r"):
            text, self.cr = text[:-1], True
        text = text.replace("\r\n", "\n").replace("\r", "\n")
        self.text = self.text[self.at:] + text
        self.at = 0
        return True

    def read(self, size=-1):
        if size is None or size < 0:
            while self._more():
                pass
            out, self.text, self.at = self.text[self.at:], "", 0
            return out
        while len(self.text) - self.at < size and self._more():
            pass
        out = self.text[self.at:self.at + size]
        self.at += len(out)
        return out

    def readline(self):
        while True:
            k = self.text.find("\n", self.at)
            if k >= 0:
                out = self.text[self.at:k + 1]
                self.at = k + 1
                return out
            if not self._more():
                out = self.text[self.at:]
                self.at = len(self.text)
                return out

    def __iter__(self):
        return self

    def __next__(self):
        line = self.readline()
        if not line:
            raise StopIteration
        return line

    def close(self):
        self.done = True


def _raw_blocks(path):
    with open(path, "rb") as f:
        data = f.read()
    for k in range(0, len(data), 8192):
        yield data[k:k + 8192]


def _gzip(data):
    """data as a gzip file (RFC 1952), from zlib's deflate stream."""
    import struct
    import zlib
    raw = zlib.compress(data)[2:-4]  # without the zlib header and Adler-32 trailer
    return b"\x1f\x8b\x08\x00\x00\x00\x00\x00\x00\xff" + raw + struct.pack("<II", zlib.crc32(data) & 0xFFFFFFFF, len(data) & 0xFFFFFFFF)


class _GzipText:
    """A gzip file written as text (gzip.open(name, 'wt')): compressed when closed."""

    def __init__(self, name, encoding):
        self.name, self.encoding, self.parts = name, encoding or "utf-8", []

    def write(self, s):
        enc = self.encoding
        if self.parts:
            # (a byte order mark only at the start, as gzip.open's text wrapper writes)
            enc = {"utf_8_sig": "utf-8", "utf_16": "utf-16-le", "utf_32": "utf-32-le"}.get(_codec(enc), enc)
        self.parts.append(s.encode(enc))

    def close(self):
        with open(self.name, "wb") as f:
            f.write(_gzip(b"".join(self.parts)))


_ZIPS = (".bz2", ".gz", ".xz", ".lzma")


def _open(path, mode, encoding=None):
    """np.lib._datasource.open(path, mode, encoding=encoding) for a local file:
    the file, or the file with a compression suffix added, by its suffix."""
    names = [path]
    if os.path.splitext(path)[1] not in _ZIPS:
        names += [path + z for z in _ZIPS]
    found = None
    for name in names:
        if os.path.exists(name):
            found = name
            break
    if found is None:
        raise FileNotFoundError(f"{path} not found.")
    ext = os.path.splitext(found)[1]
    if ext in (".bz2", ".xz", ".lzma"):
        raise NotImplementedError("%s files: %s compression is not supported by sagebrush's numpy yet" % (ext, "bzip2" if ext == ".bz2" else "xz"))
    if ext == ".gz":
        if "w" in mode:
            return _GzipText(found, encoding)
        with open(found, "rb") as f:
            data = f.read()
        return _LazyText(_gunzip(data), encoding)
    if "w" in mode:
        return open(found, "w", encoding=encoding)
    return _LazyText(_raw_blocks(found), encoding)


def _refuse_zip(path):
    ext = os.path.splitext(path)[1]
    if ext in (".bz2", ".xz", ".lzma"):
        raise NotImplementedError("%s files: %s compression is not supported by sagebrush's numpy yet" % (ext, "bzip2" if ext == ".bz2" else "xz"))


# ------------------------------------------------------------------ loadtxt (NumPy's C text reader: tokenize.cpp, rows.c, conversions.c)

# Python's whitespace, str.isspace's (Py_UNICODE_ISSPACE)
_SPACES = "\t\n\v\f\r\x1c\x1d\x1e\x1f \x85\xa0 " + "".join(chr(c) for c in range(0x2000, 0x200b)) + "    　"
# the tokenizer's states
_INIT, _CHECKQ, _UNQ, _UNQ_WS, _Q, _QDQ, _LINE_END, _EAT_CRLF, _GOTO_END = range(9)
# the buffer's: a file's text (lines in it), one line of an iterable, the end
_MAY_NL, _IS_LINE, _FILE_END = range(3)


class _Tokenizer:
    """NumPy's text reader tokenizer (numpy/_core/src/multiarray/textreading/tokenize.cpp)."""

    def __init__(self, chunks, delimiter, comment, quote):
        self.chunks = chunks
        self.buf, self.pos, self.end, self.bstate = "", 0, 0, _MAY_NL
        self.state = _INIT
        self.delim, self.comment, self.quote = delimiter, comment, quote
        self.ws = delimiter is None
        self.unq = _UNQ_WS if self.ws else _UNQ
        # (what ends an unquoted field: a line end, the delimiter (any whitespace), the comment)
        cls = "\r\n" + (_SPACES if self.ws else delimiter) + (comment or "")
        self.stops = re.compile("[" + "".join("\\" + c if c in "\\]^-[" else c for c in cls) + "]")

    def row(self):
        """The next row's fields, and whether the input ended."""
        if self.state == _INIT and self.pos < self.end:
            r = self._fast_row()
            if r is not None:
                return r
        fields = []
        first_quoted = False
        finished = False
        while True:
            if self.state == _INIT:
                fields.append([])
                self.state = _CHECKQ
            if self.pos >= self.end:
                if self.bstate == _IS_LINE and self.state != _Q:
                    break
                nxt = next(self.chunks, None)
                if nxt is None:
                    self.bstate = _FILE_END
                    self.buf, self.pos, self.end = "", 0, 0
                    finished = True
                    break
                self.buf, line = nxt
                self.pos, self.end = 0, len(self.buf)
                self.bstate = _IS_LINE if line else _MAY_NL
                if self.end == 0:
                    break
            if self._core(fields):
                first_quoted = True
            if self.state == _LINE_END:
                break
        if self.bstate == _IS_LINE:
            self.bstate = _MAY_NL
            if self.pos < self.end:
                raise ValueError("Found an unquoted embedded newline within a single line of input.  This is currently not supported.")
        out = ["".join(f) for f in fields]
        # (one empty field is an empty line; splitting at whitespace drops a
        # last empty field, as " 1 ".split() does; NumPy checks the first
        # field's quoting for both)
        n = len(out)
        if (n == 1 or (n > 0 and self.ws)) and not first_quoted and out[-1] == "":
            out.pop()
        self.state = _INIT
        return out, finished

    def _fast_row(self):
        # (a line with no quote character, no carriage return inside and no
        # character str.split and Python's whitespace disagree on: split by
        # str.split, which gives the tokenizer's fields; None for any other)
        buf, pos = self.buf, self.pos
        if self.bstate == _IS_LINE:
            line, nxt = buf[pos:self.end], self.end
            if line.endswith("\n"):
                line = line[:-2] if line.endswith("\r\n") else line[:-1]
            elif line.endswith("\r"):
                line = line[:-1]
            if "\n" in line:
                return None
        else:
            nl = buf.find("\n", pos, self.end)
            if nl < 0:
                return None
            line, nxt = buf[pos:nl], nl + 1
        if "\r" in line or (self.quote is not None and self.quote in line):
            return None
        if self.comment is not None:
            k = line.find(self.comment)
            if k >= 0:
                line = line[:k]
        if self.ws:
            if "\ufeff" in line:
                return None
            fields = line.split()
        else:
            fields = line.split(self.delim)
            if len(fields) == 1 and not fields[0]:
                fields = []
        self.pos = nxt
        if self.bstate == _IS_LINE:
            self.bstate = _MAY_NL
        return fields, False

    def skip_line(self):
        self.state = _GOTO_END
        return self.row()[1]

    def _core(self, fields):
        buf, pos, stop, st = self.buf, self.pos, self.end, self.state
        opened = False
        if st == _CHECKQ:
            if self.ws:
                while pos < stop and buf[pos].isspace() and buf[pos] not in "\r\n":
                    pos += 1
                if pos == stop:
                    self.pos = pos
                    return False
            if buf[pos] == self.quote:
                opened = len(fields) == 1
                st = _Q
                pos += 1
            else:
                st = self.unq
        if st == _UNQ or st == _UNQ_WS:
            start = pos
            m = self.stops.search(buf, pos, stop)
            if m is None:
                pos = stop
            else:
                pos = m.start()
                c = buf[pos]
                st = (_EAT_CRLF if c == "\r" else _LINE_END if c == "\n"
                      else _INIT if (c.isspace() if self.ws else c == self.delim) else _GOTO_END)
            fields[-1].append(buf[start:pos])
            pos += 1
        elif st == _Q:
            start = pos
            q = buf.find(self.quote, pos, stop) if pos < stop else -1
            if q >= 0:
                pos = q
                st = _QDQ
            else:
                pos = stop
            fields[-1].append(buf[start:pos])
            pos += 1
        elif st == _QDQ:
            if buf[pos] == self.quote:
                fields[-1].append(self.quote)
                st = _Q
                pos += 1
            else:
                st = self.unq
        elif st == _GOTO_END:
            if self.bstate != _MAY_NL:
                pos = stop
                st = _LINE_END
            else:
                while pos < stop:
                    c = buf[pos]
                    if c == "\r":
                        st = _EAT_CRLF
                        break
                    if c == "\n":
                        st = _LINE_END
                        break
                    pos += 1
                pos += 1
        elif st == _EAT_CRLF:
            if buf[pos] == "\n":
                pos += 1
            st = _LINE_END
        self.state, self.pos = st, pos
        return opened


def _strip_ws(s):
    if s and not s[0].isspace() and not s[-1].isspace():
        return s
    i, j = 0, len(s)
    while i < j and s[i].isspace():
        i += 1
    while j > i and s[j - 1].isspace():
        j -= 1
    return s[i:j]


_NAN = float("nan")
# PyOS_string_to_double's grammar (with inf, infinity and nan, any case)
_DOUBLE = re.compile(r"[+-]?(?:(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?|[iI][nN][fF](?:[iI][nN][iI][tT][yY])?|[nN][aA][nN])")
_SIGNED = re.compile(r"[+-]?[0-9]+")
_UNSIGNED = re.compile(r"\+?[0-9]+")


def _double(t):
    """The double of a whole numeral (PyOS_string_to_double's), its NaN's sign kept."""
    c = t[-1:]
    if c in "nN" and c:
        return -_NAN if t[0] == "-" else _NAN
    return float(t)


def _prefix(s, i):
    """The longest numeral at s[i:] (PyOS_string_to_double with an end pointer)."""
    m = _DOUBLE.match(s, i)
    if m is None:
        raise ValueError
    return _double(m.group()), m.end()


def _to_float(s):
    # (Python's float reads what NumPy's parser does, but for underscores and non-ASCII digits)
    if "_" not in s and s.isascii():
        try:
            return float(s)
        except ValueError:
            pass
    t = _strip_ws(s)
    if _DOUBLE.fullmatch(t) is None:
        raise ValueError
    return _double(t)


def _to_complex(s, unit="j"):
    # (conversions.c's to_complex_int, parentheses allowed)
    i, n = 0, len(s)
    while i < n and s[i].isspace():
        i += 1
    paren = False
    if i < n and s[i] == "(":
        paren = True
        i += 1
        while i < n and s[i].isspace():
            i += 1
    re_, i = _prefix(s, i)
    if i == n:
        if paren:
            raise ValueError
        return complex(re_, 0.0)
    c = s[i]
    if c == unit:
        re_, im = 0.0, re_
        i += 1
    elif c == "+" or c == "-":
        if c == "+":
            i += 1
        im, i = _prefix(s, i)
        if i >= n or s[i] != unit:
            raise ValueError
        i += 1
    else:
        im = 0.0
    if paren:
        while i < n and s[i].isspace():
            i += 1
        if i < n and s[i] == ")":
            i += 1
        else:
            raise ValueError
    while i < n and s[i].isspace():
        i += 1
    if i != n:
        raise ValueError
    return complex(re_, im)


def _int_parser(lo, hi, signed):
    pat = _SIGNED if signed else _UNSIGNED

    def parse(s):
        if s.isdigit() and s.isascii():
            v = int(s)
            if v <= hi:
                return v
            raise ValueError
        t = _strip_ws(s)
        if pat.fullmatch(t) is None:
            raise ValueError
        v = int(t)
        if not lo <= v <= hi:
            raise ValueError
        return v
    return parse


def _parser(dtype):
    """The field parser of a dtype, as the C reader's set_from_ucs4: ValueError for a field it can't read."""
    k = dtype.kind
    if k == "f":
        return _to_float
    if k == "c":
        return _to_complex
    if k == "b":
        p = _int_parser(-2**63, 2**63 - 1, True)
        return lambda s: p(s) != 0
    if k in "iu":
        bits = 8 * dtype.itemsize
        if k == "i":
            return _int_parser(-2**(bits - 1), 2**(bits - 1) - 1, True)
        return _int_parser(0, 2**bits - 1, False)
    # (str and object: the field itself)
    return lambda s: s


def _create_conv_funcs(converters, num_fields, usecols):
    if callable(converters):
        return [converters] * num_fields
    if not isinstance(converters, dict):
        raise TypeError("converters must be a dictionary mapping columns to converter functions or a single callable.")
    funcs = [None] * num_fields
    for key, value in converters.items():
        try:
            column = operator.index(key)
        except TypeError:
            raise TypeError("keys of the converters dictionary must be integers; got %.100r" % (key,)) from None
        if usecols is not None:
            # (the first use of that column, as NumPy's)
            for i in range(num_fields):
                if column == usecols[i]:
                    column = i
                    break
            else:
                continue
        else:
            if column < -num_fields or column >= num_fields:
                raise ValueError("converter specified for column %d, which is invalid for the number of fields %d." % (column, num_fields))
            if column < 0:
                column += num_fields
        if not callable(value):
            raise TypeError("values of the converters dictionary must be callable, but the value associated with the key %r is not" % (key,))
        funcs[column] = value
    return funcs


def _control(obj, name):
    if obj is None:
        return None
    if not isinstance(obj, str) or len(obj) != 1:
        raise TypeError("Text reading control character must be a single unicode character or None; but got: %.100r" % (obj,))
    if obj in "\r\n":
        raise TypeError(f"control character '{name}' cannot be a newline (`\\r` or `\\n`).")
    return obj


def _chunks(data, filelike, encoding):
    # a file's text in NumPy's chunks of 2**14 characters, read as needed; an iterable's items, a line each
    if filelike:
        while True:
            text = data.read(1 << 14)
            if not text:
                return
            yield text, False
    for line in data:
        if isinstance(line, bytes):
            line = line.decode(encoding or "utf-8")
        elif not isinstance(line, str):
            raise TypeError("non-string returned while reading data")
        yield line, True


def _preprocess_comments(iterable, comments, encoding):
    for line in iterable:
        if isinstance(line, bytes):
            line = line.decode(encoding)
        for c in comments:
            line = line.split(c, 1)[0]
        yield line


def _load(data, delimiter, comment, quote, usecols, skiplines, max_rows, converters, dtype, encoding, filelike, byte_converters, shown=None):
    """NumPy's _load_from_filelike: the rows of the data as a 2-d array."""
    delimiter = _control(delimiter, "delimiter")
    comment = _control(comment, "comment")
    quote = _control(quote, "quotechar")
    # (NumPy 2.5's error_if_matching_control_characters, names and order: comment and quotechar, then comment and
    # delimiter, then quotechar and delimiter, then whitespace against the whitespace delimiter)
    pair = None
    if comment is not None and comment == quote:
        pair = "comment", "quotechar"
    elif comment is not None and comment == delimiter:
        pair = "comment", "delimiter"
    elif quote is not None and quote == delimiter:
        pair = "quotechar", "delimiter"
    elif delimiter is None and comment is not None and comment.isspace():
        # (the whitespace delimiter: any whitespace)
        pair = "delimiter", "comment"
    elif delimiter is None and quote is not None and quote.isspace():
        pair = "delimiter", "quotechar"
    if pair is not None:
        raise TypeError("The values for control characters '%s' and '%s' are incompatible" % pair)
    if encoding is not None and not isinstance(encoding, str):
        raise TypeError("encoding must be a unicode string.")
    if usecols is not None:
        cols = []
        for c in usecols:
            try:
                cols.append(operator.index(c))
            except TypeError:
                raise TypeError("usecols must be an int or a sequence of ints but it contains at least one element of type '%s'" % (type(c).__name__,)) from None
        usecols = cols
    tok = _Tokenizer(_chunks(data, filelike, encoding), delimiter, comment, quote)
    for _ in range(skiplines):
        if tok.skip_line():
            break
    parse = _parser(dtype)
    ncols = len(usecols) if usecols is not None else -1
    funcs = None
    started = False
    rows = []
    while max_rows < 0 or len(rows) < max_rows:
        fields, finished = tok.row()
        n = len(fields)
        if n == 0:
            if finished:
                break
            continue
        if not started:
            started = True
            if ncols == -1:
                ncols = n
            if converters is not None:
                funcs = _create_conv_funcs(converters, ncols, usecols)
        row_count = len(rows)
        if usecols is None and ncols != n:
            raise ValueError("the number of columns changed from %d to %d at row %d; use `usecols` to select a subset and avoid this error" % (ncols, n, row_count + 1))
        if usecols is None and funcs is None:
            # (the common case in one go; a field that fails is found and reported below)
            try:
                rows.append([parse(s) for s in fields])
                if finished:
                    break
                continue
            except ValueError:
                pass
        row = []
        for i in range(ncols):
            if usecols is None:
                col = i
            else:
                col = usecols[i]
                if col < 0:
                    col += n
                if col < 0 or col >= n:
                    raise ValueError("invalid column index %d at row %d with %d columns" % (usecols[i], row_count + 1, n))
            s = fields[col]
            f = funcs[i] if funcs is not None else None
            try:
                if f is None:
                    v = parse(s)
                else:
                    v = _pack(f(s.encode("latin1") if byte_converters else s), dtype)
            except Exception as e:
                raise ValueError("could not convert string %.100r to %s at row %d, column %d." % (s, shown or dtype, row_count, col + 1)) from e
            row.append(v)
        rows.append(row)
        if finished:
            break
    if not rows:
        return np.empty((0, ncols if ncols != -1 else 1), dtype=dtype)
    if dtype.kind == "O":
        # (each field one element, whatever a converter made of it: a tuple too)
        out = np.empty((len(rows), ncols), dtype=object)
        for i, row in enumerate(rows):
            for j, v in enumerate(row):
                out[i, j] = v
        return out
    return np.array(rows, dtype=dtype)


def _pack(value, dtype):
    # (a converter's result stored as an element of dtype, NumPy's PyArray_Pack)
    if dtype.kind == "O":
        return value
    if isinstance(value, (list, tuple)):
        # (a sequence is an element only as the number its type makes of it, which NumPy's setitem asks for first:
        # __int__ or __index__ for an int, __float__ or __index__ for a float, __complex__ too for a complex, and
        # its truth for a bool)
        t = type(value)
        if dtype.kind == "b":
            value = bool(value)
        elif dtype.kind in "iu" and (hasattr(t, "__int__") or hasattr(t, "__index__")):
            value = int(value)
        elif dtype.kind == "f" and (hasattr(t, "__float__") or hasattr(t, "__index__")):
            value = float(value)
        elif dtype.kind == "c" and (hasattr(t, "__complex__") or hasattr(t, "__float__") or hasattr(t, "__index__")):
            value = complex(value)
        else:
            # (otherwise NumPy's error, which the reader reports as a conversion error)
            raise ValueError("setting an array element with a sequence.")
    if dtype.kind != "b" and isinstance(value, np.ndarray) and value.ndim:
        raise ValueError("setting an array element with a sequence.")
    if dtype.kind in "iuf" and isinstance(value, complex):
        if not isinstance(value, np.generic):
            # (a Python complex: NumPy's int and float setitem take real numbers only)
            raise TypeError("must be real number, not complex")
        if dtype.kind != "u":
            # (a NumPy complex scalar: its real part, with NumPy's warning; an unsigned dtype's C cast warns itself)
            warnings.warn("Casting complex values to real discards the imaginary part", np.exceptions.ComplexWarning, stacklevel=2)
            value = value.real
    if isinstance(value, bytes) and dtype.kind in "biufc":
        # (NumPy's numeric setitem parses bytes as it does text)
        value = value.decode("latin1")
    if isinstance(value, str) and dtype.kind in "biufc":
        # (NumPy's numeric setitem of text: Python's own parse of it)
        value = {"b": bool, "i": int, "u": int, "f": float, "c": complex}[dtype.kind](value)
    if dtype.kind == "U" and isinstance(value, bytes):
        # (NumPy's str setitem of bytes: decoded as ASCII)
        value = value.decode("ascii")
    if dtype.kind in "iu" and not isinstance(value, np.ndarray) and not (dtype.kind == "u" and isinstance(value, np.generic)):
        # (NumPy's integer setitem: the value as a Python int (int(), so an int
        # subclass, __index__, __int__, a float truncated, a NumPy scalar for a
        # signed dtype), then NumPy's OverflowError for one the dtype can't hold,
        # which the reader reports as a conversion error; NumPy scalars into an
        # unsigned dtype are a C cast, which wraps)
        value = int(value)
        _int_bounds([(value,)], dtype)
    one = np.empty(1, dtype=dtype)
    one[0] = value
    if dtype.kind in "fc" and isinstance(value, (int, float, complex)):
        _overflow_warning(one, [value], dtype)
    return one[0]


def _read(fname, *, delimiter=',', comment='#', quote='"', imaginary_unit='j', usecols=None, skiplines=0,
          max_rows=None, converters=None, ndmin=None, unpack=False, dtype=np.float64, encoding=None):
    byte_converters = False
    if encoding == 'bytes':
        encoding = None
        byte_converters = True
    if dtype is None:
        raise TypeError("a dtype must be provided.")
    orig = dtype
    dtype, refuse = _native(dtype)
    if _structured(dtype):
        raise NotImplementedError("loadtxt with a structured dtype: structured arrays are not supported by sagebrush's numpy yet")
    dtype = np.dtype(dtype)
    # (U0: a "flexible" string dtype, read as objects and then cast, which discovers the length)
    flexible = dtype.kind == "U" and dtype.itemsize == 0
    if flexible:
        read_dtype, dtype = dtype, np.dtype(object)
    if usecols is not None:
        try:
            usecols = list(usecols)
        except TypeError:
            usecols = [usecols]
    _check_ndmin(ndmin)
    if comment is None:
        comments = None
    else:
        if "" in comment:
            raise ValueError("comments cannot be an empty string. Use comments=None to disable comments.")
        comments = tuple(comment)
        comment = None
        if len(comments) == 0:
            comments = None
        elif len(comments) == 1:
            if isinstance(comments[0], str) and len(comments[0]) == 1:
                comment = comments[0]
                comments = None
        elif delimiter in comments:
            raise TypeError(f"Comment characters '{comments}' cannot include the delimiter '{delimiter}'")
    if comments is not None:
        if quote is not None:
            raise ValueError("when multiple comments or a multi-character comment is given, quotes are not supported.  In this case quotechar must be set to None.")
    if len(imaginary_unit) != 1:
        raise ValueError('len(imaginary_unit) must be 1.')
    _check_nonneg_int(skiplines)
    if max_rows is not None:
        _check_nonneg_int(max_rows)
    else:
        max_rows = -1
    fh_closing_ctx = contextlib.nullcontext()
    filelike = False
    try:
        if isinstance(fname, os.PathLike):
            fname = os.fspath(fname)
        if isinstance(fname, str):
            fh = _open(fname, 'rt', encoding=encoding)
            if encoding is None:
                encoding = getattr(fh, 'encoding', 'latin1')
            fh_closing_ctx = contextlib.closing(fh)
            data = fh
            filelike = True
        else:
            if encoding is None:
                encoding = getattr(fname, 'encoding', 'latin1')
            data = iter(fname)
    except TypeError as e:
        raise ValueError(f"fname must be a string, filehandle, list of strings,\nor generator. Got {type(fname)} instead.") from e
    with fh_closing_ctx:
        if comments is not None:
            if filelike:
                data = iter(data)
                filelike = False
            data = _preprocess_comments(data, comments, encoding)
        arr = _load(data, delimiter, comment, quote, usecols, skiplines, max_rows, converters, dtype, encoding, filelike, byte_converters,
                    ('>' + orig[1:]) if refuse else None)
        if flexible:
            if converters is not None:
                # (a converter's bytes are text decoded as ASCII, as NumPy's str setitem)
                for i in range(arr.shape[0]):
                    for j in range(arr.shape[1]):
                        if isinstance(arr[i, j], bytes):
                            arr[i, j] = arr[i, j].decode("ascii")
            arr = arr.astype(read_dtype)
    arr = _ensure_ndmin(arr, ndmin)
    if arr.shape:
        if arr.shape[0] == 0:
            warnings.warn(f'loadtxt: input contained no data: "{fname}"', category=UserWarning, stacklevel=4)
    if refuse:
        raise refuse
    if unpack:
        return arr.T
    return arr


@_public
def loadtxt(fname, dtype=float, comments='#', delimiter=None, converters=None, skiprows=0, usecols=None,
            unpack=False, ndmin=0, encoding=None, max_rows=None, *, quotechar=None, like=None):
    """Load data from a text file, as NumPy's loadtxt.

    Examples:
        >>> import numpy as np, io
        >>> np.loadtxt(io.StringIO("0 1\\n2 3"))
        array([[0., 1.],
               [2., 3.]])
    """
    if like is not None:
        r = _like("loadtxt", loadtxt, like, (fname,), dict(
            dtype=dtype, comments=comments, delimiter=delimiter, converters=converters, skiprows=skiprows,
            usecols=usecols, unpack=unpack, ndmin=ndmin, encoding=encoding, max_rows=max_rows))
        if r is not _GO:
            return r
        # (NumPy's own dispatch passes no quotechar)
        quotechar = None
    if dtype is None:
        dtype = np.float64
    comment = comments
    if comment is not None:
        if isinstance(comment, (str, bytes)):
            comment = [comment]
        comment = [x.decode('latin1') if isinstance(x, bytes) else x for x in comment]
    if isinstance(delimiter, bytes):
        delimiter = delimiter.decode('latin1')
    return _read(fname, dtype=dtype, comment=comment, delimiter=delimiter, converters=converters,
                 skiplines=skiprows, usecols=usecols, unpack=unpack, ndmin=ndmin, encoding=encoding,
                 max_rows=max_rows, quote=quotechar)


# ------------------------------------------------------------------ genfromtxt (numpy/lib/_iotools.py)

def _decode_line(line, encoding=None):
    if type(line) is bytes:
        if encoding is None:
            encoding = "latin1"
        line = line.decode(encoding)
    return line


def _asunicode(s):
    if isinstance(s, bytes):
        return s.decode('latin1')
    return str(s)


def _asbytes(s):
    if isinstance(s, bytes):
        return s
    return str(s).encode('latin1')


class LineSplitter:
    def autostrip(self, method):
        return lambda input: [_.strip() for _ in method(input)]

    def __init__(self, delimiter=None, comments='#', autostrip=True, encoding=None):
        delimiter = _decode_line(delimiter)
        comments = _decode_line(comments)
        self.comments = comments
        if (delimiter is None) or isinstance(delimiter, str):
            delimiter = delimiter or None
            _handyman = self._delimited_splitter
        elif hasattr(delimiter, '__iter__'):
            _handyman = self._variablewidth_splitter
            idx = np.cumsum([0] + list(delimiter)).tolist()
            delimiter = [slice(i, j) for (i, j) in itertools.pairwise(idx)]
        elif int(delimiter):
            (_handyman, delimiter) = (self._fixedwidth_splitter, int(delimiter))
        else:
            (_handyman, delimiter) = (self._delimited_splitter, None)
        self.delimiter = delimiter
        if autostrip:
            self._handyman = self.autostrip(_handyman)
        else:
            self._handyman = _handyman
        self.encoding = encoding

    def _delimited_splitter(self, line):
        if self.comments is not None:
            line = line.split(self.comments)[0]
        line = line.strip(" \r\n")
        if not line:
            return []
        return line.split(self.delimiter)

    def _fixedwidth_splitter(self, line):
        if self.comments is not None:
            line = line.split(self.comments)[0]
        line = line.strip("\r\n")
        if not line:
            return []
        fixed = self.delimiter
        slices = [slice(i, i + fixed) for i in range(0, len(line), fixed)]
        return [line[s] for s in slices]

    def _variablewidth_splitter(self, line):
        if self.comments is not None:
            line = line.split(self.comments)[0]
        if not line:
            return []
        slices = self.delimiter
        return [line[s] for s in slices]

    def __call__(self, line):
        return self._handyman(_decode_line(line, self.encoding))


def _str2bool(value):
    value = value.upper()
    if value == 'TRUE':
        return True
    elif value == 'FALSE':
        return False
    else:
        raise ValueError("Invalid boolean")


class ConverterError(Exception):
    pass


class ConverterLockError(ConverterError):
    pass


class ConversionWarning(UserWarning):
    """Rows genfromtxt skipped (invalid_raise=False), as numpy.lib._iotools.ConversionWarning."""


ConverterError.__module__ = ConverterLockError.__module__ = ConversionWarning.__module__ = "numpy.lib._iotools"


_HEXFLOAT = re.compile(r"\s*[+-]?0[xX](?:[0-9a-fA-F]+\.?[0-9a-fA-F]*|\.[0-9a-fA-F]+)(?:[pP][+-]?[0-9]+)?\s*")


def _no_longdouble(value):
    # (the extended precision step of NumPy's upgrade chain: Sagebrush's numpy
    # has no long double; the fields only C's strtold reads, a hexadecimal
    # float or a number before a NUL, are refused, any other one isn't a long double)
    if _HEXFLOAT.fullmatch(value) or ("\x00" in value and _DOUBLE.fullmatch(value.split("\x00")[0].strip())):
        raise NotImplementedError("genfromtxt with dtype=None and a field only a long double reads (%r): long double is not supported by sagebrush's numpy yet" % (value,))
    raise ValueError(value)


def _int64(x):
    v = int(x)
    if not -2**63 <= v < 2**63:
        raise OverflowError("Python int too large to convert to C long")
    return np.int64(v)


def _uint64(x):
    v = int(x)
    if not 0 <= v < 2**64:
        raise OverflowError("Python int too large to convert to C unsigned long" if v > 0 else "can't convert negative int to unsigned")
    return np.uint64(v)


class StringConverter:
    """numpy.lib._iotools.StringConverter: a column's conversion function,
    upgraded through bool, int, float, complex, str as values require."""
    _mapper = [(np.bool, _str2bool, False),
               (np.int_, int, -1),
               (np.float64, float, np.nan),
               (np.complex128, complex, np.nan + 0j),
               (None, _no_longdouble, np.nan),
               (np.integer, int, -1),
               (np.floating, float, np.nan),
               (np.complexfloating, complex, np.nan + 0j),
               (np.str_, _asunicode, '???'),
               (None, _asbytes, '???'),
               ]

    @classmethod
    def _getdtype(cls, val):
        # (np.array(val).dtype: an object that is no number, text or array, a converter's own class say, is object,
        # even with __index__ or __float__)
        if not (val is None or isinstance(val, (bool, int, float, complex, str, bytes, np.generic, np.ndarray, list, tuple))
                or hasattr(val, "__array__") or hasattr(val, "__array_interface__")):
            return np.dtype(object)
        return np.array(val).dtype

    @classmethod
    def _dtypeortype(cls, dtype):
        return dtype.type

    @classmethod
    def _find_map_entry(cls, dtype):
        for i, (deftype, func, default_def) in enumerate(cls._mapper):
            if deftype is not None and dtype.type == deftype:
                return i, (deftype, func, default_def)
        for i, (deftype, func, default_def) in enumerate(cls._mapper):
            if deftype is not None and np.issubdtype(dtype.type, deftype):
                return i, (deftype, func, default_def)
        raise LookupError

    def __init__(self, dtype_or_func=None, default=None, missing_values=None, locked=False):
        self._locked = bool(locked)
        if dtype_or_func is None:
            self.func = _str2bool
            self._status = 0
            self.default = default or False
            dtype = np.dtype('bool')
        else:
            try:
                self.func = None
                dtype = np.dtype(dtype_or_func)
            except TypeError:
                if not callable(dtype_or_func):
                    errmsg = ("The input argument `dtype` is neither a function nor a dtype (got '%s' instead)")
                    raise TypeError(errmsg % type(dtype_or_func))
                self.func = dtype_or_func
                if default is None:
                    try:
                        default = self.func('0')
                    except ValueError:
                        default = None
                dtype = self._getdtype(default)
            try:
                self._status, (_, func, default_def) = self._find_map_entry(dtype)
            except LookupError:
                self.default = default
                _, func, _ = self._mapper[-1]
                self._status = 0
            else:
                if default is None:
                    self.default = default_def
                else:
                    self.default = default
            if self.func is None:
                self.func = func
            if self.func == self._mapper[1][1]:
                if issubclass(dtype.type, np.uint64):
                    self.func = _uint64
                elif issubclass(dtype.type, np.int64):
                    self.func = _int64
                else:
                    self.func = lambda x: int(float(x))
        if missing_values is None:
            self.missing_values = {''}
        else:
            if isinstance(missing_values, str):
                missing_values = missing_values.split(",")
            self.missing_values = set(list(missing_values) + [''])
        self._callingfunction = self._strict_call
        self.type = self._dtypeortype(dtype)
        self._checked = False
        self._initial_default = default

    def _loose_call(self, value):
        try:
            return self.func(value)
        except ValueError:
            return self.default

    def _strict_call(self, value):
        try:
            new_value = self.func(value)
            if self.func is int:
                # (NumPy's np.array(value, dtype=self.type): an OverflowError past int64,
                # and for the abstract np.integer, past the long double step, NumPy's TypeError)
                if self.type is np.integer:
                    raise TypeError("Converting 'np.integer' or 'np.signedinteger' to a dtype is not allowed")
                if not -2**63 <= new_value < 2**63:
                    raise ValueError
            return new_value
        except ValueError:
            if value.strip() in self.missing_values:
                if not self._status:
                    self._checked = False
                return self.default
            raise ValueError(f"Cannot convert string '{value}'")

    def __call__(self, value):
        return self._callingfunction(value)

    def _do_upgrade(self):
        if self._locked:
            errmsg = "Converter is locked and cannot be upgraded"
            raise ConverterLockError(errmsg)
        _statusmax = len(self._mapper)
        _status = self._status
        if _status == _statusmax:
            errmsg = "Could not find a valid conversion function"
            raise ConverterError(errmsg)
        elif _status < _statusmax - 1:
            _status += 1
        self.type, self.func, default = self._mapper[_status]
        if self.type is None:
            # (bytes_: Sagebrush's numpy has no bytes arrays; the step before it is str, which takes any text)
            self.type = np.float64
        self._status = _status
        if self._initial_default is not None:
            self.default = self._initial_default
        else:
            self.default = default

    def upgrade(self, value):
        self._checked = True
        try:
            return self._strict_call(value)
        except ValueError:
            self._do_upgrade()
            return self.upgrade(value)

    def iterupgrade(self, value):
        self._checked = True
        if not hasattr(value, '__iter__'):
            value = (value,)
        _strict_call = self._strict_call
        try:
            for _m in value:
                _strict_call(_m)
        except ValueError:
            self._do_upgrade()
            self.iterupgrade(value)

    def update(self, func, default=None, testing_value=None, missing_values='', locked=False):
        self.func = func
        self._locked = locked
        if default is not None:
            self.default = default
            self.type = self._dtypeortype(self._getdtype(default))
        else:
            try:
                tester = func(testing_value or '1')
            except (TypeError, ValueError):
                tester = None
            self.type = self._dtypeortype(self._getdtype(tester))
        if missing_values is None:
            self.missing_values = set()
        else:
            try:
                iter(missing_values)
            except TypeError:
                missing_values = [missing_values]
            if not all(isinstance(v, str) for v in missing_values):
                raise TypeError("missing_values must be strings or unicode")
            self.missing_values.update(missing_values)


_DELETECHARS = ''.join(sorted(set(r"""~!@#$%^&*()-=+~\|]}[{';: /?.>,<""")))


def _overflow_warning(output, data, dtype):
    # (np.array's cast of Python floats to float32 or complex64 warns of an overflow, as NumPy's)
    if dtype.kind in "fc" and dtype.itemsize < (8 if dtype.kind == "f" else 16) and output.size:
        wide = np.array(data, dtype=np.complex128 if dtype.kind == "c" else np.float64)
        pairs = [(output.real, wide.real), (output.imag, wide.imag)] if dtype.kind == "c" else [(output, wide)]
        over = None
        for a, w in pairs:
            o = np.isinf(a) & np.isfinite(w)
            over = o if over is None else over | o
        # (one warning for each element, as NumPy's element by element cast)
        for _ in range(int(np.count_nonzero(over))):
            warnings.warn("overflow encountered in cast", RuntimeWarning, stacklevel=4)


@_public
def genfromtxt(fname, dtype=float, comments='#', delimiter=None, skip_header=0, skip_footer=0,
               converters=None, missing_values=None, filling_values=None, usecols=None,
               names=None, excludelist=None, deletechars=_DELETECHARS, replace_space='_',
               autostrip=False, case_sensitive=True, defaultfmt="f%i", unpack=None,
               usemask=False, loose=True, invalid_raise=True, max_rows=None,
               encoding=None, *, ndmin=0, like=None):
    """An array from a text file (or a list of lines) whose fields may be
    missing, as NumPy's genfromtxt: missing fields ('' or missing_values)
    and fields that don't convert take filling_values (nan for floats, -1
    for integers); a row with another number of columns is an error, or is
    skipped with a ConversionWarning (invalid_raise=False).

    Examples:
        >>> import numpy as np, io
        >>> np.genfromtxt(io.StringIO("1,2,3\\n4,,6\\n"), delimiter=",")
        array([[ 1.,  2.,  3.],
               [ 4., nan,  6.]])
        >>> np.genfromtxt(io.StringIO("x,y\\n1,2\\n3,N/A\\n"), delimiter=",", skip_header=1, missing_values="N/A", filling_values=0)
        array([[1., 2.],
               [3., 0.]])
    """
    if like is not None:
        r = _like("genfromtxt", genfromtxt, like, (fname,), dict(
            dtype=dtype, comments=comments, delimiter=delimiter, skip_header=skip_header, skip_footer=skip_footer,
            converters=converters, missing_values=missing_values, filling_values=filling_values, usecols=usecols,
            names=names, excludelist=excludelist, deletechars=deletechars, replace_space=replace_space,
            autostrip=autostrip, case_sensitive=case_sensitive, defaultfmt=defaultfmt, unpack=unpack,
            usemask=usemask, loose=loose, invalid_raise=invalid_raise, max_rows=max_rows, encoding=encoding,
            ndmin=ndmin))
        if r is not _GO:
            return r
    if names is not None:
        raise NotImplementedError("genfromtxt with names=: structured arrays are not supported by sagebrush's numpy yet")
    if usemask:
        raise NotImplementedError("genfromtxt with usemask=True: masked arrays are not supported by sagebrush's numpy yet")
    if dtype is not None:
        if _structured(dtype) or isinstance(dtype, tuple):
            raise NotImplementedError("genfromtxt with a structured dtype: structured arrays are not supported by sagebrush's numpy yet")
    dtype, refuse = _native(dtype)
    _check_ndmin(ndmin)
    if max_rows is not None:
        if skip_footer:
            raise ValueError("The keywords 'skip_footer' and 'max_rows' can not be specified at the same time.")
        if max_rows < 1:
            raise ValueError("'max_rows' must be at least 1.")
    user_converters = converters or {}
    if not isinstance(user_converters, dict):
        raise TypeError("The input argument 'converter' should be a valid dictionary "
                        f"(got '{type(user_converters)}' instead)")
    if encoding == 'bytes':
        encoding = None
        byte_converters = True
    else:
        byte_converters = False
    if isinstance(fname, os.PathLike):
        fname = os.fspath(fname)
    if isinstance(fname, str):
        fid = _open(fname, 'rt', encoding=encoding)
        fid_ctx = contextlib.closing(fid)
    else:
        fid = fname
        fid_ctx = contextlib.nullcontext(fid)
    try:
        fhd = iter(fid)
    except TypeError as e:
        raise TypeError("fname must be a string, a filehandle, a sequence of strings,\n"
                        f"or an iterator of strings. Got {type(fname)} instead.") from e
    with fid_ctx:
        split_line = LineSplitter(delimiter=delimiter, comments=comments, autostrip=autostrip, encoding=encoding)
        try:
            for i in range(skip_header):
                next(fhd)
            first_values = None
            while not first_values:
                first_line = _decode_line(next(fhd), encoding)
                first_values = split_line(first_line)
        except StopIteration:
            first_line = ''
            first_values = []
            warnings.warn(f'genfromtxt: Empty input file: "{fname}"', stacklevel=3)
        if usecols is not None:
            try:
                usecols = [_.strip() for _ in usecols.split(",")]
            except AttributeError:
                try:
                    usecols = list(usecols)
                except TypeError:
                    usecols = [usecols, ]
        nbcols = len(usecols or first_values)
        if dtype is not None:
            dtype = np.dtype(dtype)
        if usecols:
            for (i, current) in enumerate(usecols):
                if _is_string_like(current):
                    usecols[i] = names.index(current)
                elif current < 0:
                    usecols[i] = current + len(first_values)
        user_missing_values = missing_values or ()
        if isinstance(user_missing_values, bytes):
            user_missing_values = user_missing_values.decode('latin1')
        missing_values = [[''] for _ in range(nbcols)]
        if isinstance(user_missing_values, dict):
            for (key, val) in user_missing_values.items():
                if _is_string_like(key):
                    try:
                        key = names.index(key)
                    except ValueError:
                        continue
                if usecols:
                    try:
                        key = usecols.index(key)
                    except ValueError:
                        pass
                if isinstance(val, (list, tuple)):
                    val = [str(_) for _ in val]
                else:
                    val = [str(val), ]
                if key is None:
                    for miss in missing_values:
                        miss.extend(val)
                else:
                    missing_values[key].extend(val)
        elif isinstance(user_missing_values, (list, tuple)):
            for (value, entry) in zip(user_missing_values, missing_values):
                value = str(value)
                if value not in entry:
                    entry.append(value)
        elif isinstance(user_missing_values, str):
            user_value = user_missing_values.split(",")
            for entry in missing_values:
                entry.extend(user_value)
        else:
            for entry in missing_values:
                entry.extend([str(user_missing_values)])
        user_filling_values = filling_values
        if user_filling_values is None:
            user_filling_values = []
        filling_values = [None] * nbcols
        if isinstance(user_filling_values, dict):
            for (key, val) in user_filling_values.items():
                if _is_string_like(key):
                    try:
                        key = names.index(key)
                    except ValueError:
                        continue
                if usecols:
                    try:
                        key = usecols.index(key)
                    except ValueError:
                        pass
                filling_values[key] = val
        elif isinstance(user_filling_values, (list, tuple)):
            n = len(user_filling_values)
            if (n <= nbcols):
                filling_values[:n] = user_filling_values
            else:
                filling_values = user_filling_values[:nbcols]
        else:
            filling_values = [user_filling_values] * nbcols
        if dtype is None:
            converters = [StringConverter(None, missing_values=miss, default=fill)
                          for (miss, fill) in zip(missing_values, filling_values)]
        else:
            converters = [StringConverter(dtype, locked=True, missing_values=miss, default=fill)
                          for (miss, fill) in zip(missing_values, filling_values)]
        uc_update = []
        for (j, conv) in user_converters.items():
            if _is_string_like(j):
                try:
                    j = names.index(j)
                    i = j
                except ValueError:
                    continue
            elif usecols:
                try:
                    i = usecols.index(j)
                except ValueError:
                    continue
            else:
                i = j
            if len(first_line):
                testing_value = first_values[j]
            else:
                testing_value = None
            if conv is bytes:
                user_conv = _asbytes
            elif byte_converters:
                def tobytes_first(x, conv):
                    if type(x) is bytes:
                        return conv(x)
                    return conv(x.encode("latin1"))
                user_conv = functools.partial(tobytes_first, conv=conv)
            else:
                user_conv = conv
            converters[i].update(user_conv, locked=True, testing_value=testing_value,
                                 default=filling_values[i], missing_values=missing_values[i],)
            uc_update.append((i, user_conv))
        user_converters.update(uc_update)
        rows = []
        append_to_rows = rows.append
        invalid = []
        append_to_invalid = invalid.append
        for (i, line) in enumerate(itertools.chain([first_line, ], fhd)):
            values = split_line(line)
            nbvalues = len(values)
            if nbvalues == 0:
                continue
            if usecols:
                try:
                    values = [values[_] for _ in usecols]
                except IndexError:
                    append_to_invalid((i + skip_header + 1, nbvalues))
                    continue
            elif nbvalues != nbcols:
                append_to_invalid((i + skip_header + 1, nbvalues))
                continue
            append_to_rows(tuple(values))
            if len(rows) == max_rows:
                break
    if dtype is None:
        for (i, converter) in enumerate(converters):
            current_column = [operator.itemgetter(i)(_m) for _m in rows]
            try:
                converter.iterupgrade(current_column)
            except ConverterLockError:
                errmsg = f"Converter #{i} is locked and cannot be upgraded: "
                current_column = map(operator.itemgetter(i), rows)
                for (j, value) in enumerate(current_column):
                    try:
                        converter.upgrade(value)
                    except (ConverterError, ValueError):
                        line_number = j + 1 + skip_header
                        errmsg += f"(occurred line #{line_number} for value '{value}')"
                        raise ConverterError(errmsg)
    nbinvalid = len(invalid)
    if nbinvalid > 0:
        nbrows = len(rows) + nbinvalid - skip_footer
        template = f"    Line #%i (got %i columns instead of {nbcols})"
        if skip_footer > 0:
            nbinvalid_skipped = len([_ for _ in invalid if _[0] > nbrows + skip_header])
            invalid = invalid[:nbinvalid - nbinvalid_skipped]
            skip_footer -= nbinvalid_skipped
        errmsg = [template % (i, nb) for (i, nb) in invalid]
        if len(errmsg):
            errmsg.insert(0, "Some errors were detected !")
            errmsg = "\n".join(errmsg)
            if invalid_raise:
                raise ValueError(errmsg)
            else:
                warnings.warn(errmsg, ConversionWarning, stacklevel=3)
    if skip_footer > 0:
        rows = rows[:-skip_footer]
    if loose:
        rows = list(zip(*[[conv._loose_call(_r) for _r in map(operator.itemgetter(i), rows)]
                          for (i, conv) in enumerate(converters)]))
    else:
        rows = list(zip(*[[conv._strict_call(_r) for _r in map(operator.itemgetter(i), rows)]
                          for (i, conv) in enumerate(converters)]))
    data = rows
    if dtype is None:
        column_types = [conv.type for conv in converters]
        strcolidx = [i for (i, v) in enumerate(column_types) if v == np.str_]
        if byte_converters and strcolidx:
            raise NotImplementedError("genfromtxt with encoding='bytes' and text fields: bytes arrays are not supported by sagebrush's numpy yet")
        # (NumPy sizes each text column first: max() of an empty column fails there)
        for i in strcolidx:
            max(len(row[i]) for row in data)
        base = {c_type for c, c_type in zip(converters, column_types) if c._checked}
        if len(base) != 1:
            if not converters:
                raise NotImplementedError("genfromtxt with dtype=None and no columns: NumPy's result is an empty structured array, which sagebrush's numpy doesn't have yet")
            raise NotImplementedError("genfromtxt with dtype=None and columns of different types: structured arrays are not supported by sagebrush's numpy yet")
        uniform_type, = base
        output = np.array(data, dtype=uniform_type)
    else:
        if user_converters:
            ishomogeneous = True
            descr = []
            for i, ttype in enumerate([conv.type for conv in converters]):
                if i in user_converters:
                    ishomogeneous &= (ttype == dtype.type)
                    if np.issubdtype(ttype, np.character):
                        ttype = np.dtype("U%d" % max(len(row[i]) for row in data))
                    descr.append(('', ttype))
                else:
                    descr.append(('', dtype))
            if not ishomogeneous:
                if len(descr) > 1:
                    raise NotImplementedError("genfromtxt with converters of other types than dtype: structured arrays are not supported by sagebrush's numpy yet")
                else:
                    dtype = np.dtype(ttype)
        if dtype.kind in "biufc":
            # (a bytes value, a filling value say, is read as its text, as NumPy's numeric setitem does)
            data = [tuple(v.decode("latin1") if isinstance(v, bytes) else v for v in row) for row in data]
        _int_bounds(data, dtype)
        output = np.array(data, dtype)
        _overflow_warning(output, data, output.dtype)
    if refuse:
        raise refuse
    output = _ensure_ndmin(output, ndmin)
    if unpack:
        return output.T
    return output


# ------------------------------------------------------------------ savetxt

class _WriteWrap:
    """A stream savetxt writes to: text, or bytes in the encoding."""

    def __init__(self, fh, encoding):
        self.fh = fh
        self.encoding = encoding
        self.do_write = self.first_write

    def close(self):
        self.fh.close()

    def write(self, v):
        self.do_write(v)

    def write_bytes(self, v):
        if isinstance(v, bytes):
            self.fh.write(v)
        else:
            self.fh.write(v.encode(self.encoding))

    def write_normal(self, v):
        self.fh.write(_asunicode(v))

    def first_write(self, v):
        try:
            self.write_normal(v)
            self.write = self.write_normal
        except TypeError:
            self.write_bytes(v)
            self.write = self.write_bytes


@_public
def savetxt(fname, X, fmt='%.18e', delimiter=' ', newline='\n', header='', footer='', comments='# ', encoding=None):
    """Save an array to a text file, as NumPy's savetxt (a .gz name: gzip-compressed).

    Examples:
        >>> import numpy as np, io
        >>> f = io.StringIO()
        >>> np.savetxt(f, [[1, 2], [3, 4]], fmt='%d', delimiter=',')
        >>> print(f.getvalue(), end='')
        1,2
        3,4
    """
    own_fh = False
    if isinstance(fname, os.PathLike):
        fname = os.fspath(fname)
    if _is_string_like(fname):
        _refuse_zip(fname)
        open(fname, 'wt').close()
        fh = _open(fname, 'wt', encoding=encoding)
        own_fh = True
    elif hasattr(fname, 'write'):
        fh = _WriteWrap(fname, encoding or 'latin1')
    else:
        raise ValueError('fname must be a string or file handle')
    try:
        X = np.asarray(X)
        if X.ndim == 0 or X.ndim > 2:
            raise ValueError(f"Expected 1D or 2D array, got {X.ndim}D array instead")
        elif X.ndim == 1:
            X = np.atleast_2d(X).T
            ncol = 1
        else:
            ncol = X.shape[1]
        iscomplex_X = np.iscomplexobj(X)
        if type(fmt) in (list, tuple):
            if len(fmt) != ncol:
                raise AttributeError(f'fmt has wrong shape.  {str(fmt)}')
            format = delimiter.join(fmt)
        elif isinstance(fmt, str):
            n_fmt_chars = fmt.count('%')
            error = ValueError(f'fmt has wrong number of % formats:  {fmt}')
            if n_fmt_chars == 1:
                if iscomplex_X:
                    fmt = [f' ({fmt}+{fmt}j)', ] * ncol
                else:
                    fmt = [fmt, ] * ncol
                format = delimiter.join(fmt)
            elif iscomplex_X and n_fmt_chars != (2 * ncol):
                raise error
            elif ((not iscomplex_X) and n_fmt_chars != ncol):
                raise error
            else:
                format = fmt
        else:
            raise ValueError(f'invalid fmt: {fmt!r}')
        if len(header) > 0:
            header = header.replace('\n', '\n' + comments)
            fh.write(comments + header + newline)
        if iscomplex_X:
            # (the parts as NumPy scalars of the real dtype, as NumPy's complex scalars' .real and .imag)
            part = X.real.dtype.type
            for row in X:
                row2 = []
                for number in row:
                    row2.extend((part(number.real), part(number.imag)))
                s = format % tuple(row2) + newline
                fh.write(s.replace('+-', '-'))
        else:
            for row in X:
                try:
                    v = format % tuple(row) + newline
                except TypeError as e:
                    raise TypeError(f"Mismatch between array dtype ('{str(X.dtype)}') and "
                                    f"format specifier ('{format}')") from e
                fh.write(v)
        if len(footer) > 0:
            footer = footer.replace('\n', '\n' + comments)
            fh.write(comments + footer + newline)
    finally:
        if own_fh:
            fh.close()


# ------------------------------------------------------------------ fromstring, fromfile, tofile (numpy/_core/src/multiarray/ctors.c, arraytypes.c.src)

_C_SPACE = " \t\n\v\f\r"
_LONG = 2**63
_ULONG = 2**64
_NUM_HEAD = re.compile(r"[+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?")


def _skip_cspace(b, i, n):
    while i < n and b[i] in _C_SPACE:
        i += 1
    return i


def _strtod(b, i, n):
    """NumPyOS_ascii_strtod: (value, end); a failure's end is after the leading whitespace, its value -1.0."""
    i = _skip_cspace(b, i, n)
    p = i
    neg = False
    if p < n and b[p] in "+-":
        neg = b[p] == "-"
        p += 1
    if b[p:p + 3].lower() == "nan":
        p += 3
        if p < n and b[p] == "(":
            q = p + 1
            while q < n and (b[q].isalnum() and b[q] < "\x80" or b[q] == "_"):
                q += 1
            p = q + 1 if q < n and b[q] == ")" else q
        return _NAN, p
    if b[p:p + 3].lower() == "inf":
        p += 3
        if b[p:p + 5].lower() == "inity":
            p += 5
        return (-float("inf") if neg else float("inf")), p
    m = _NUM_HEAD.match(b, i)
    if m is None:
        return -1.0, i
    return float(m.group()), m.end()


def _strtoul(b, i, n):
    # PyOS_strtoul in base 10: (value, end, overflowed); no sign; an end after the whitespace when no digits
    i = _skip_cspace(b, i, n)
    j = i
    while j < n and "0" <= b[j] <= "9":
        j += 1
    if j == i:
        return 0, i, False
    v = int(b[i:j])
    if v >= _ULONG:
        return _ULONG - 1, j, True
    return v, j, False


def _fromstr_int(b, i, n, bits, signed):
    # (NumPy's fromstr of the C long types: PyOS_strtol, PyOS_strtoul, then the C cast)
    if not signed:
        v, j, _ = _strtoul(b, i, n)
        return _wrap(v, bits, False), j
    # PyOS_strtol: whitespace, a sign, then PyOS_strtoul; an overflow is LONG_MAX
    k = _skip_cspace(b, i, n)
    neg = False
    if k < n and b[k] in "+-":
        neg = b[k] == "-"
        k += 1
    u, j, over = _strtoul(b, k, n)
    if not over and u < _LONG:
        v = -u if neg else u
    elif neg and not over and u == _LONG:
        v = -_LONG
    else:
        v = _LONG - 1
    return _wrap(v, bits, True), j


def _wrap(v, bits, signed):
    v %= 1 << bits
    if signed and v >= 1 << (bits - 1):
        v -= 1 << bits
    return v


_NOREAD = object()  # (a scanf that read no number: a matching failure)


class _Pushed:
    """A value read with an invalid character pushed back after it (CDOUBLE_scan's
    ungetc('a')): no separator can follow it."""

    def __init__(self, value):
        self.value = value


def _scan_int(b, i, n, bits, signed):
    # glibc's scanf %d / %u: strtol or strtoul (a sign either way), clamped at 64 bits, then the C cast
    k = _skip_cspace(b, i, n)
    if k >= n:
        return None, k
    p = k
    neg = False
    if b[p] in "+-":
        neg = b[p] == "-"
        p += 1
    j = p
    while j < n and "0" <= b[j] <= "9":
        j += 1
    if j == p:
        return _NOREAD, p
    v = int(b[p:j])
    if signed:
        v = -v if neg else v
        v = max(-_LONG, min(_LONG - 1, v))
    else:
        v = _ULONG - 1 if v >= _ULONG else (-v % _ULONG if neg else v)
    return _wrap(v, bits, signed), j


def _ftolf(b, i, n):
    """NumPyOS_ascii_ftolf, fromfile's scan of a float: read_numberlike_string's
    longest float-like text (consumed), then strtod of it; None at the end of
    the file, _NOREAD when nothing parses."""
    if i >= n:
        return None, i
    k = p = _skip_cspace(b, i, n)

    def word(p, rest):
        for ch in rest:
            if p < n and b[p].lower() == ch:
                p += 1
            else:
                return p, False
        return p, True
    if p < n and b[p] in "+-":
        p += 1
    if p < n and b[p] in "nN":
        p, whole = word(p + 1, "an")
        if whole and p < n and b[p] == "(":
            p += 1
            while p < n and (b[p] < "\x80" and b[p].isalnum() or b[p] == "_"):
                p += 1
            if p < n and b[p] == ")":
                p += 1
    elif p < n and b[p] in "iI":
        p, _ = word(p + 1, "nfinity")
    else:
        while p < n and "0" <= b[p] <= "9":
            p += 1
        ok = True
        if p < n and b[p] == ".":
            p += 1
            q = p
            while p < n and "0" <= b[p] <= "9":
                p += 1
            ok = p > q
        if ok and p < n and b[p] in "eE":
            p += 1
            if p < n and b[p] in "+-":
                p += 1
            while p < n and "0" <= b[p] <= "9":
                p += 1
    token = b[k:p]
    if not token:
        return _NOREAD, p
    v, j = _strtod(token, 0, len(token))
    if j == 0:
        return _NOREAD, p
    return v, p


def _element_reader(dtype, scan):
    """(read(b, i, n) -> (value, end)) for a dtype: the C fromstr (or, scan=True, fromfile's scanf) function."""
    k = dtype.kind
    if k in "iu":
        bits, signed = 8 * dtype.itemsize, k == "i"
        if scan:
            return lambda b, i, n: _scan_int(b, i, n, bits, signed)
        return lambda b, i, n: _fromstr_int(b, i, n, bits, signed)
    if scan and k == "f":
        return _ftolf
    if scan and k == "b":
        def scan_bool(b, i, n):
            v, j = _ftolf(b, i, n)
            return (v if v is None or v is _NOREAD else v != 0), j
        return scan_bool
    if scan and k == "c":
        def scan_complex(b, i, n):
            # (CDOUBLE_scan: the real part, then a peek at the next character, whether the real part read or not)
            re_, j = _ftolf(b, i, n)
            if re_ is None:
                return None, j
            ok = re_ is not _NOREAD
            if j < n and b[j] in "+-":
                im, k = _ftolf(b, j, n)
                if im is not None and im is not _NOREAD and k < n and b[k] == "j":
                    return (complex(re_, im) if ok else _NOREAD), k + 1
                # (the character after it read, and an invalid one pushed back in its place: the file's position is
                # after the imaginary part's text, or one before the end at the end; no separator follows)
                end = k if k < n else n - 1
                return (_Pushed(complex(re_, 0.0)) if ok else _NOREAD), end
            if j < n and b[j] == "j":
                return (complex(0.0, re_) if ok else _NOREAD), j + 1
            return (complex(re_, 0.0) if ok else _NOREAD), j
        return scan_complex
    if k == "b":
        def boolean(b, i, n):
            v, j = _strtod(b, i, n)
            return v != 0, j
        return boolean
    if k == "f":
        return _strtod
    if k == "c":
        def cplx(b, i, n):
            re_, j = _strtod(b, i, n)
            if j < n and b[j] in "+-":
                s = j
                im, j = _strtod(b, j, n)
                if j < n and b[j] == "j":
                    return complex(re_, im), j + 1
                return complex(re_, 0.0), s
            if j < n and b[j] == "j":
                return complex(0.0, re_), j + 1
            return complex(re_, 0.0), j
        return cplx
    return None


def _clean_sep(sep):
    # swab_separator: whitespace runs as one ' ' (any whitespace, or none), a ' ' in front, and, as NumPy's
    # (its test is s[-1] == ' '), a second ' ' after a trailing one but none after a separator ending otherwise
    out = []
    if sep and sep[0] not in _C_SPACE:
        out.append(" ")
    skip = False
    for c in sep:
        if c in _C_SPACE:
            if not skip:
                out.append(" ")
                skip = True
        else:
            out.append(c)
            skip = False
    if out and out[-1] == " ":
        out.append(" ")
    return "".join(out)


def _skip_sep(b, i, n, sep):
    """(status, end): 0 a separator matched, -1 the end, -2 no separator."""
    s, start = 0, i
    while True:
        if i >= n:
            return -1, i
        if s == len(sep):
            return (0 if i != start else -2), i
        c = b[i]
        if sep[s] == " ":
            if c not in _C_SPACE:
                s += 1
                continue
        elif sep[s] != c:
            return -2, i
        else:
            s += 1
        i += 1


def _from_text(b, dtype, count, sep, scan):
    """NumPy's array_from_text: the values, how many were read, the offset after the last separator."""
    # (the bytes as latin-1 text, a character each, which Python's string functions read fastest)
    b = b.decode("latin1")
    read = _element_reader(dtype, scan)
    sep = _clean_sep(sep.decode("latin1"))
    n = len(b)
    values = []
    i = 0
    status = 0
    while count < 0 or len(values) < count:
        if scan:
            v, j = read(b, i, n)
            if v is None:
                # (the end of the file, after the whitespace the scan consumed)
                i = j
                status = -1
                break
            if v is _NOREAD:
                # (what the scan consumed stays consumed: a sign, whitespace)
                i = j
                status = -2
                break
            if type(v) is _Pushed:
                values.append(v.value)
                i = j
                status = -1 if count == len(values) else -2
                break
        else:
            if i >= n:
                status = -1
                break
            v, j = read(b, i, n)
            if j == i:
                status = -2
                break
            if j > n:
                status = -1
                break
        values.append(v)
        i = j
        status, i = _skip_sep(b, i, n, sep)
        if status < 0:
            if count == len(values):
                status = -1
            break
    # (the caller raises for unmatched data, after the file's position is set, as NumPy's)
    return values, i, status == -2


_UNMATCHED = "string or file could not be read to its end due to unmatched data"


def _array(values, dtype, size):
    a = np.zeros(size, dtype=dtype)
    if values:
        a[:len(values)] = np.array(values, dtype=dtype) if dtype.kind != "b" else np.array(values, dtype=bool)
    return a


def _count(count):
    count = operator.index(count)
    if not -2**63 <= count < 2**63:
        raise OverflowError("Python int too large to convert to C ssize_t")
    return count


@_public
def fromstring(string, dtype=None, count=-1, sep='', *, like=None):
    """A 1-d array of the numbers in a string, separated by sep, as NumPy's
    fromstring (its binary mode, sep='', removed: use frombuffer).

    Examples:
        >>> import numpy as np
        >>> np.fromstring('1 2', dtype=int, sep=' ')
        array([1, 2])
    """
    # (the arguments converted first, then like=, as NumPy's argument parser does)
    # (NumPy's "s#" conversion: a str or bytes; another buffer, even a read-only memoryview, is refused)
    if isinstance(string, str):
        b = string.encode("utf-8")
    elif isinstance(string, bytes):
        b = bytes(string)
    else:
        try:
            memoryview(string)
        except TypeError:
            raise TypeError("a bytes-like object is required, not '%s'" % (type(string).__name__,)) from None
        raise TypeError("fromstring() argument 1 must be read-only bytes-like object, not %s" % (_qualname(type(string)),))
    given = (dtype, count, sep)
    dtype, refuse = _native(dtype)
    dtype = np.dtype(float if dtype is None else dtype)
    count = _count(count)
    _check_sep(sep, "fromstring")
    if like is not None:
        r = _like("fromstring", fromstring, like, (string,), _given(("dtype", "count", "sep"), given, (None, -1, "")))
        if r is not _GO:
            return r
    if sep == "":
        raise ValueError("The binary mode of fromstring is removed, use frombuffer instead")
    if dtype.kind == "O":
        raise ValueError("Cannot create an object array from a string")
    if dtype.itemsize == 0:
        raise ValueError("zero-valued itemsize")
    if _element_reader(dtype, False) is None:
        raise ValueError("don't know how to read character strings with that array type")
    values, _, bad = _from_text(b, dtype, count, sep.encode("utf-8"), False)
    if bad:
        raise ValueError(_UNMATCHED)
    if refuse:
        raise refuse
    # (count past the data: NumPy leaves the rest of the array uninitialized; here, as np.empty's, zeros)
    return _array(values, dtype, len(values) if count < 0 else count)


def _qualname(t):
    # (a C type's tp_name, as CPython's argument errors show it: "array.array", "numpy.ndarray", "bytearray")
    m = getattr(t, "__module__", "builtins")
    return m + "." + t.__name__ if m in ("array", "mmap", "numpy") else t.__name__


def _given(names, values, defaults):
    # (the keywords a C function's like= dispatch passes on: those given; here, those not at their defaults)
    return {k: v for k, v, d in zip(names, values, defaults) if not (v is d or (type(v) is type(d) and v == d))}


def _check_sep(sep, name, k=4):
    # (NumPy's "s" argument conversion: a str, as a C string, with no NUL)
    if not isinstance(sep, str):
        raise TypeError("%s() argument %d must be str, not %s" % (name, k, "None" if sep is None else type(sep).__name__))
    if "\x00" in sep:
        raise ValueError("embedded null character")


_ASCII_CODECS = {"utf_8", "ascii", "latin_1", "cp1252"}


def _is_ascii(data):
    try:
        data.decode("ascii")
    except UnicodeDecodeError:
        return False
    return True


def _text_handle(f):
    """A file opened in text mode, whose raw bytes NumPy reads and writes past its encoding."""
    try:
        import _pyjs_open
    except ImportError:
        return False
    return isinstance(f, _pyjs_open.TextFile)


def _text_refused(what):
    return NotImplementedError("%s on a file opened in text mode, at a position or with an encoding where its raw bytes "
                               "aren't its text, is not supported by sagebrush's numpy yet: open the file in binary mode" % what)


def _real_file(f, write):
    """The file object as NumPy's npy_PyFile_Dup2 needs it: an operating system file, not an in-memory one."""
    try:
        import _pyjs_open
        if isinstance(f, _pyjs_open._Mixin):
            return f
    except ImportError:
        pass
    if isinstance(f, (io.BytesIO, io.StringIO)):
        raise io.UnsupportedOperation("fileno")
    f.fileno()
    return f


def _read_bytes(f, size=-1):
    data = f.read(size) if size >= 0 else f.read()
    if isinstance(data, str):
        data = data.encode(getattr(f, "encoding", None) or "utf-8")
    return data


@_public
def fromfile(file, dtype=None, count=-1, sep='', offset=0, *, like=None):
    """An array from a file's binary data (sep='') or its text (numbers
    separated by sep), as NumPy's fromfile; an open file is read from its
    position, which is left after what was read.

    Examples:
        >>> import numpy as np, tempfile, os
        >>> p = os.path.join(tempfile.mkdtemp(), 'a.bin')
        >>> np.array([1, 2, 3], dtype=np.int16).tofile(p)
        >>> np.fromfile(p, dtype=np.int16)
        array([1, 2, 3], dtype=int16)
    """
    given = (dtype, count, sep, offset)
    dtype, refuse = _native(dtype)
    dt = np.dtype(float if dtype is None else dtype)
    count = _count(count)
    _check_sep(sep, "fromfile")
    offset = operator.index(offset)
    if like is not None:
        r = _like("fromfile", fromfile, like, (file,), _given(("dtype", "count", "sep", "offset"), given, (None, -1, "", 0)))
        if r is not _GO:
            return r
    if isinstance(file, os.PathLike):
        file = os.fspath(file)
    if offset != 0 and sep != "":
        raise TypeError("'offset' argument only permitted for binary files")
    own = isinstance(file, (str, bytes))
    if isinstance(file, bytes):
        file = os.fsdecode(file)
    f = open(file, "rb") if own else _real_file(file, False)
    text = None
    if not own and _text_handle(f):
        # (NumPy reads the file's bytes, not its decoded text, from the byte its text was read to)
        if "+" in f.mode or "r" not in f.mode:
            raise _text_refused("np.fromfile")
        with open(f.name, "rb") as g:
            raw = g.read()
        pos = _byte_position(f, raw)
        if pos is None:
            raise _text_refused("np.fromfile")
        text, f = f, io.BytesIO(raw)
        f.seek(pos)
    try:
        if offset:
            # (fseek's: a position before the file's start is an error, and the position is kept)
            pos = f.tell() + offset
            if pos < 0:
                raise OSError(22, "Invalid argument")
            f.seek(pos)
        if dt.kind == "O":
            raise ValueError("Cannot read into object array")
        if dt.itemsize == 0:
            return np.empty(count, dtype=dt)
        if sep == "":
            size = dt.itemsize
            if count < 0:
                start = f.tell()
                f.seek(0, 2)
                total = f.tell() - start
                f.seek(start)
                # (C's division, toward zero)
                count = total // size if total >= 0 else -(-total // size)
                if count < 0:
                    raise ValueError("negative dimensions are not allowed")
            data = _read_bytes(f, count * size)
            n = len(data) // size
            if len(data) != n * size:
                # (fread's partial element: read, but not stored)
                pass
            if refuse:
                raise refuse
            if dt.kind == "U":
                # (UCS4 code units, NUL padded; a lone surrogate is kept, as NumPy's; a unit past U+10FFFF is an
                # error here (NumPy's is a SystemError))
                return np.array([data[k * size:(k + 1) * size].decode("utf-32-le", "surrogatepass").rstrip("\x00") for k in range(n)], dtype=dt)
            return np.frombuffer(data[:n * size], dtype=dt).copy()
        if dt.kind not in "biufc":
            raise ValueError("Unable to read character files of that array type")
        start = f.tell()
        data = _read_bytes(f)
        values, end, bad = _from_text(data, dt, count, sep.encode("utf-8"), True)
        f.seek(start + end)
        if bad:
            raise ValueError(_UNMATCHED)
        if refuse:
            raise refuse
        return _array(values, dt, len(values))
    finally:
        if own:
            f.close()
        elif text is not None:
            _text_after(text, f.getvalue(), f.tell())


def _byte_position(text, raw):
    """The byte of the file that a text file's position is at (what CPython's
    TextIOWrapper.tell() answers), or None when its text isn't its bytes decoded."""
    k = text.tell()
    content = text.getvalue()
    at = getattr(text, "_npy_at", None)
    if at is not None and at[0] == content and k >= at[1]:
        # (after an earlier fromfile: the text from its character at[1] on is the file's bytes from at[2] decoded
        # afresh, as a decoder set to that byte decodes them)
        enc = "utf-8" if _codec(text.encoding) == "utf_8_sig" else text.encoding
        pos = _byte_offset(text, raw[at[2]:], k - at[1], content[at[1]:], enc)
        return None if pos is None else at[2] + pos
    return _byte_offset(text, raw, k, content, text.encoding)


def _byte_offset(text, raw, k, content, encoding):
    if k == 0:
        return 0
    errors = text.errors
    try:
        whole = raw.decode(encoding, errors)
    except UnicodeDecodeError:
        return None
    i = k
    universal = text._readnl == ""
    if whole != content:
        # (universal newlines: "\r\n" and "\r" read as "\n")
        if "\r" in content or whole.replace("\r\n", "\n").replace("\r", "\n") != content:
            return None
        universal = True
        i = j = 0
        while j < k:
            i += 2 if whole.startswith("\r\n", i) else 1
            j += 1
    if universal and whole[:i].endswith("\r"):
        # (CPython's tell() just after a "\r" whose "\n" may follow: a cookie with the decoder's state, which
        # NumPy can't take as a file offset; at the file's end, the state is gone if the text was read with
        # read() but not with read(n), which can't be told apart here)
        if i >= len(whole):
            return None
        raise OverflowError("int too big to convert")
    if errors == "strict":
        head = whole[:i].encode(encoding)
        return len(head) if raw.startswith(head) else None
    if errors not in ("replace", "backslashreplace", "surrogateescape") or _codec(encoding) in ("utf_16", "utf_32"):
        # (an error handler that drops bytes, or a byte order mark choosing the byte order: the byte isn't known)
        return None
    # (a handler that decodes any bytes: CPython's tell() feeds the decoder a byte at a time to the first byte where
    # it has given i characters or more; a plain offset only with exactly i and none of a character's first bytes
    # held, which a decoder keeps until the next byte shows them invalid; else a cookie with the decoder's state)
    skip = 0
    if _codec(encoding) == "utf_8_sig":
        # (a byte order mark is passed over; a start of one is held as a character's first bytes)
        encoding = "utf-8"
        skip = 3 if raw.startswith(b"\xef\xbb\xbf") else 0

    def held(b):
        for j in range(b - 1, max(b - 4, skip - 1), -1):
            try:
                raw[j:b].decode(encoding)
                return 0
            except UnicodeDecodeError as e:
                if e.start == 0 and e.reason == "unexpected end of data":
                    return b - j
        return 0

    def given(b):
        return len(raw[skip:b - held(b)].decode(encoding, errors))

    lo, hi = skip, len(raw) + 1
    while lo < hi:
        mid = (lo + hi) // 2
        if given(mid) >= i:
            hi = mid
        else:
            lo = mid + 1
    if lo > len(raw):
        # (only the end of the input gives them: CPython's cookie asks for it, unless the text was read with
        # read(), which can't be told apart here)
        return None
    if held(lo) or given(lo) != i:
        raise OverflowError("int too big to convert")
    return lo


def _text_after(text, raw, pos):
    """A text file read as bytes left after its first pos bytes, as NumPy's
    seek of the file to the position it read to.  Sagebrush's text file is
    its decoded text (newlines translated unless newline= was given), so a
    position between a \\r and a \\n leaves the \\n to be read next, as a
    TextIOWrapper does: the text is decoded on both sides of it."""
    done = raw[:pos].decode(text.encoding, "replace" if text.errors == "strict" else text.errors)
    content = text.getvalue()
    if text.errors != "strict":
        # (a handler that decodes any bytes: the rest decoded from the byte reached, as the next read's decoder
        # starts there, so a character's bytes cut there are replaced on their own)
        # (a byte order mark only at the file's start)
        rest = raw[pos:].decode("utf-8" if pos and _codec(text.encoding) == "utf_8_sig" else text.encoding, text.errors)
        if "\r" not in content:
            done, rest = (s.replace("\r\n", "\n").replace("\r", "\n") for s in (done, rest))
        nl = text._readnl
        io.StringIO.__init__(text, done + rest)
        text._readnl = nl
        text.seek(len(done))
        # (where its text starts afresh, for the next fromfile's _byte_position)
        text._npy_at = (done + rest, len(done), pos)
        if pos and not done and "seek" not in vars(text):
            # (only a byte order mark read: the text's start is then the byte after it, and after a seek to 0 the
            # file's first byte, as CPython's seek(0) starts the decoder afresh)
            cls = type(text)

            def seek(p, whence=0):
                if whence == 0 and p == 0:
                    text._npy_at = None
                return cls.seek(text, p, whence)
            text.seek = seek
        return
    if "\r" in content:
        # (newline= given: the text as decoded)
        text.seek(len(done))
        _strict_rest(text, raw, pos)
        return
    head = done.replace("\r\n", "\n").replace("\r", "\n")
    if done.endswith("\r"):
        whole = raw.decode(text.encoding, "replace")
        if whole.startswith(done) and whole[len(done):len(done) + 1] == "\n":
            rest = whole[len(done):].replace("\r\n", "\n").replace("\r", "\n")
            io.StringIO.__init__(text, head + rest)
    text.seek(len(head))
    _strict_rest(text, raw, pos)


def _strict_rest(text, raw, pos):
    """A strict text file left at a byte inside a character (or a byte order
    mark): CPython's next read decodes from that byte and raises, as here
    until the next seek."""
    codec = _codec(text.encoding)
    if codec in ("utf_16", "utf_32"):
        return
    try:
        raw[pos:].decode("utf-8" if pos and codec == "utf_8_sig" else text.encoding)
        return
    except UnicodeDecodeError as e:
        err = (e.encoding, e.object, e.start, e.end, e.reason)
    cls = type(text)

    def readcheck():
        cls._readcheck(text)
        raise UnicodeDecodeError(*err)

    def seek(*args):
        del text._readcheck, text.seek
        return cls.seek(text, *args)
    text._readcheck = readcheck
    text.seek = seek


def tofile(a, fid, sep='', format='%s'):
    """ndarray.tofile: the array's elements in C order, as binary data (sep='') or as text."""
    _check_sep(sep, "tofile", 2)
    _check_sep(format, "tofile", 3)
    if isinstance(fid, os.PathLike):
        fid = os.fspath(fid)
    own = isinstance(fid, (str, bytes))
    if isinstance(fid, bytes):
        fid = os.fsdecode(fid)
    f = open(fid, "wb") if own else _real_file(fid, True)
    text = None
    if not own and _text_handle(f):
        # (NumPy writes the bytes past the file's text layer: they are gathered, then written by _text_write)
        if not _at_end(f) and _codec(f.encoding or "utf-8") not in _ASCII_CODECS:
            raise _text_refused("ndarray.tofile")
        text, parts = f, []
        write = parts.append
        f.flush()
    else:
        if not own and hasattr(f, "flush"):
            f.flush()
        write = f.write
    try:
        if sep == "":
            if a.dtype.kind == "O":
                raise OSError("cannot write object arrays to a file in binary mode")
            if a.itemsize:
                write(a.tobytes(order="C"))
            return None
        seps = sep.encode("utf-8")
        items = a.ravel(order="C").tolist() if a.dtype.kind != "O" else list(a.ravel(order="C"))
        last = len(items) - 1
        for k, x in enumerate(items):
            s = str(x) if not format else format % (x,)
            write(s.encode("ascii"))
            if k != last:
                write(seps)
        return None
    finally:
        if own:
            f.close()
        elif text is not None:
            _text_write(text, b"".join(parts))


def _at_end(f):
    # (a text file only written, at its end, or past it after _text_write)
    return not ("+" in f.mode or "r" in f.mode or f.tell() < len(f.getvalue()))


def _text_write(f, data):
    """Bytes written to a text file past its text layer, as NumPy's tofile
    writes them.  ASCII in an ASCII-compatible encoding is the same text, unless
    the file writes "\\n" as something else; other bytes are written after the
    file's text, which a file written to its end allows: the file is then
    appended to, its position at the file's end, as CPython's tell() says."""
    if not data:
        return
    if _codec(f.encoding or "utf-8") in _ASCII_CODECS and _is_ascii(data) and not (b"\n" in data and f._readnl in ("\r", "\r\n")):
        f.write(data.decode("ascii"))
        return
    if not _at_end(f):
        raise _text_refused("ndarray.tofile")
    with open(f.name, "ab") as g:
        g.write(data)
    f._append = True
    _raw_tail(f)
    f._reset()


def _raw_tail(f):
    """A text file with bytes written past its buffer, as _text_write writes
    them: appended to from then on, its position the file's size after each
    flush (CPython's tell()) and its newlines written as before.  A seek
    elsewhere, in a file not opened for appending, reads the file back as its
    text, where later writes overwrite it; refused where its bytes aren't
    text in its encoding."""
    cls, nl = type(f), f._readnl

    def reset():
        io.StringIO.__init__(f, "")
        f._readnl = nl
        # (written at a position past the empty buffer's end, text is still the buffer's)
        cls.seek(f, os.path.getsize(f.name))

    def seek(pos, whence=0):
        f.flush()
        end = cls.tell(f)
        if whence in (1, 2) and pos == 0:
            return cls.seek(f, end)
        if whence != 0 or not isinstance(pos, int) or pos < 0 or pos >= end:
            return cls.seek(f, pos, whence)
        with open(f.name, "rb") as g:
            raw = g.read()
        try:
            whole = raw.decode(f.encoding, f.errors)
            head = raw[:pos].decode(f.encoding, f.errors) if pos else ""
            same = whole.encode(f.encoding, f.errors) == raw and (not pos or head.encode(f.encoding, f.errors) == raw[:pos])
        except UnicodeError:
            same = False
        if not same:
            raise _text_refused("A seek after ndarray.tofile")
        del f.seek, f._reset
        f._append = False
        io.StringIO.__init__(f, whole)
        f._readnl = nl
        f.write = write
        return cls.seek(f, len(head))

    def write(s):
        # (CPython's text file overwrites bytes from the byte its position is at: the characters written replace
        # as many bytes, not as many characters; refused where the bytes then aren't text in its encoding)
        enc, errors = f.encoding, f.errors
        # (text its encoding can't write is refused before anything is written, as CPython's)
        if isinstance(s, str):
            s.encode(enc, errors)
        c, before = cls.tell(f), f.getvalue()
        n = cls.write(f, s)
        after, e = f.getvalue(), cls.tell(f)
        if c > len(before):
            return n
        b = len(before[:c].encode(enc, errors))
        new = after[:e].encode(enc, errors)[b:]
        old = before.encode(enc, errors)
        want = old[:b] + new + old[b + len(new):]
        if want == after.encode(enc, errors):
            return n
        try:
            text = want.decode(enc, errors)
            at = len(want[:b + len(new)].decode(enc, errors))
            ok = text.encode(enc, errors) == want
        except UnicodeError:
            ok = False
        io.StringIO.__init__(f, text if ok else before)
        f._readnl = nl
        cls.seek(f, at if ok else c)
        if not ok:
            raise _text_refused("A write after ndarray.tofile")
        return n

    f._reset = reset
    if "a" not in f.mode:
        f.seek = seek
