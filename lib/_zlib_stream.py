"""zlib's streaming objects for Sagebrush: compressobj's Compress and _ZlibDecompressor, and compress() with a
wbits of its own (zlib, raw deflate or gzip framing).

Sagebrush's deflate writes stored blocks (the data uncompressed, in blocks of at most 65,535 bytes): every stream it
makes is valid and any inflater reads it (CPython's zlib and gzip among them: test/gzip.test.ts), but above level 0 it
is larger than CPython's zlib makes it and its bytes differ from CPython's (zlib.compress, compressobj, and so
gzip.compress and GzipFile's writes). At level 0
a stream of one block (its data at most 65,535 bytes) is CPython's byte for byte; past that, zlib splits its stored
blocks by its output buffer's room, which these don't follow. A zlib header gives the window wbits asks for (78 01 for
15, as zlib.compress's has been) and FLEVEL 0 at every level; a gzip header is zlib's for the level asked for (XFL 2 at
level 9, 4 at level 0 or 1 or with the Huffman-only, RLE or fixed strategy, else 0; MTIME 0 and OS 3, Unix), as
CPython's zlib.compress(wbits=31) writes it on Linux.

_ZlibDecompressor is zlib.decompressobj's inflater with CPython's interface for it (the one the compression package's
DecompressReader drives): the input it hasn't consumed kept inside, needs_input, and EOFError past the end. Its
inflater may hold back input zlib's would have consumed when max_length stops it, so needs_input can be false a call
earlier than CPython's; the output is the same.
"""

import zlib

__all__ = ["Compress", "compressobj", "compress", "_ZlibDecompressor"]

_STORED_MAX = 65535


def _framing(wbits):
    # (zlib's: 9..15 a zlib stream (8 read as 9), -15..-9 raw deflate (-8 as -9), 25..31 gzip (24 as 25))
    if not isinstance(wbits, int):
        wbits = wbits.__index__()
    if 8 <= wbits <= 15:
        return "zlib"
    if -15 <= wbits <= -8:
        return "raw"
    if 24 <= wbits <= 31:
        return "gzip"
    return None


def _level(level):
    if not isinstance(level, int):
        level = level.__index__()
    return level


def _stored(data, final):
    # (data as stored blocks: each of at most 65,535 bytes, the last one final when final is true; no data, one block)
    out = bytearray()
    n = len(data)
    start = 0
    while True:
        size = min(_STORED_MAX, n - start)
        last = start + size >= n
        out.append(1 if (final and last) else 0)
        out += size.to_bytes(2, "little") + (size ^ 0xFFFF).to_bytes(2, "little")
        out += data[start:start + size]
        start += size
        if last:
            return bytes(out)


class Compress:
    """A compression object, as zlib.compressobj() returns: compress() gives the stream's bytes made so far, flush()
    the rest (Z_FINISH ends the stream; Z_SYNC_FLUSH and Z_FULL_FLUSH end it at a byte boundary, with an empty
    stored block)."""

    def __init__(self, level=-1, method=8, wbits=15, memLevel=8, strategy=0, zdict=None):
        level = _level(level)
        kind = _framing(wbits)
        if kind is None or method != zlib.DEFLATED or not 1 <= memLevel <= 9 or not 0 <= strategy <= 4 \
                or not -1 <= level <= 9:
            raise ValueError("Invalid initialization option")
        if zdict is not None:
            raise NotImplementedError("zlib: compressobj(zdict=) is not in Sagebrush's zlib")
        self._kind = kind
        # (a zlib header's CMF: deflate with the window wbits asks for, as zlib's (8 is 9); FLG makes it a multiple of
        # 31, FLEVEL 0)
        w = max(abs(wbits if isinstance(wbits, int) else wbits.__index__()) & 15, 9)
        cmf = ((w - 8) << 4) | 8
        self._zhead = bytes((cmf, (31 - (cmf * 256) % 31) % 31))
        # (zlib's deflate.c: XFL 2 for level 9, 4 for the fastest levels and strategies, else 0)
        self._xfl = 2 if level == 9 else 4 if (0 <= level <= 1 or strategy >= 2) else 0
        self._pending = bytearray()
        self._started = False
        self._finished = False
        self._check = 1 if kind == "zlib" else 0
        self._size = 0

    def _header(self):
        if self._started:
            return b""
        self._started = True
        if self._kind == "zlib":
            return self._zhead
        if self._kind == "gzip":
            return b"\x1f\x8b\x08\x00\x00\x00\x00\x00" + bytes((self._xfl, 3))
        return b""

    def _take(self, data):
        if self._kind == "zlib":
            self._check = zlib.adler32(data, self._check)
        elif self._kind == "gzip":
            self._check = zlib.crc32(data, self._check)
        self._size += len(data)
        self._pending += data

    def compress(self, data):
        if self._finished:
            raise zlib.error("Error -2 while compressing data: inconsistent stream state")
        data = memoryview(data).tobytes()
        self._take(data)
        out = bytearray(self._header())
        # (only whole blocks before a flush: the rest waits for more data, as zlib's buffer does)
        while len(self._pending) > _STORED_MAX:
            out += _stored(bytes(self._pending[:_STORED_MAX]), False)
            del self._pending[:_STORED_MAX]
        return bytes(out)

    def flush(self, mode=zlib.Z_FINISH):
        if not isinstance(mode, int):
            mode = mode.__index__()
        if mode == zlib.Z_NO_FLUSH:
            return b""
        if self._finished:
            raise zlib.error("Error -2 while flushing: inconsistent stream state")
        out = bytearray(self._header())
        if mode == zlib.Z_FINISH:
            out += _stored(bytes(self._pending), True)
            del self._pending[:]
            if self._kind == "zlib":
                out += self._check.to_bytes(4, "big")
            elif self._kind == "gzip":
                out += self._check.to_bytes(4, "little") + (self._size & 0xFFFFFFFF).to_bytes(4, "little")
            self._finished = True
            return bytes(out)
        # (Z_SYNC_FLUSH, Z_FULL_FLUSH and the others: the data so far, then an empty stored block)
        if self._pending:
            out += _stored(bytes(self._pending), False)
            del self._pending[:]
        out += b"\x00\x00\x00\xff\xff"
        return bytes(out)

    def copy(self):
        raise NotImplementedError("zlib: Compress.copy() is not in Sagebrush's zlib")


def compressobj(level=-1, method=8, wbits=15, memLevel=8, strategy=0, zdict=None):
    return Compress(level, method, wbits, memLevel, strategy, zdict)


def compress(data, level=-1, wbits=15):
    level = _level(level)
    if not -1 <= level <= 9 or _framing(wbits) is None:
        raise zlib.error("Bad compression level")
    c = Compress(level, zlib.DEFLATED, wbits)
    return c.compress(data) + c.flush()


class _ZlibDecompressor:
    """Create a decompressor object for decompressing data incrementally.

    wbits = 15
    zdict
        The predefined compression dictionary. This is a sequence of bytes
        (such as a bytes object) containing subsequences that are expected
        to occur frequently in the data that is to be compressed. Those
        subsequences that are expected to be most common should come at the
        end of the dictionary. This must be the same dictionary as used by the
        compressor that produced the input data."""

    def __init__(self, wbits=15, zdict=b""):
        self._d = zlib.decompressobj(wbits, zdict)
        self._tail = b""
        self.eof = False
        self.unused_data = b""
        self.needs_input = True

    def decompress(self, data, max_length=-1):
        if self.eof:
            raise EOFError("End of stream already reached")
        if not isinstance(max_length, int):
            max_length = max_length.__index__()
        data = self._tail + memoryview(data).tobytes()
        out = self._d.decompress(data, max_length if max_length >= 0 else 0)
        self._tail = self._d.unconsumed_tail
        if self._d.eof:
            self.eof = True
            self.unused_data = self._d.unused_data
            self.needs_input = False
        else:
            # (CPython's: input is needed once none is left unconsumed, as zlib's avail_in reaching 0, even when the
            # bound stopped the output; a stream that hasn't ended has more input to come)
            self.needs_input = not self._tail
        return out
