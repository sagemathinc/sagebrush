"""zlib's streaming objects for Sagebrush: compressobj's Compress and _ZlibDecompressor, and compress() with a
wbits of its own (zlib, raw deflate or gzip framing).

Sagebrush's deflate writes stored blocks (the data uncompressed, in blocks of at most 65,531 bytes): every stream it
makes is valid and any inflater reads it (CPython's zlib and gzip among them: test/gzip.test.ts), but above level 0 it
is larger than CPython's zlib makes it and its bytes differ from CPython's (zlib.compress, compressobj, and so
gzip.compress and GzipFile's writes). At level 0
a stream of one block (its data at most 65,531 bytes, zlib's first block) is CPython's byte for byte; past that, zlib
splits its stored blocks by its output buffer's room, which these follow only for a second block. A zlib header gives the window wbits asks for and zlib's
FLEVEL for the level and strategy (78 01 at level 0 or 1, 78 5e at 2 to 5, 78 9c at 6 and the default, 78 da at 7 to 9,
for a wbits of 15), as CPython's, with FDICT and the dictionary's Adler-32 after it when compressobj has a non-empty zdict
(stored blocks never refer back into the dictionary); a gzip header is zlib's for the level asked for (XFL 2 at
level 9, 4 at level 0 or 1 or with the Huffman-only, RLE or fixed strategy, else 0; MTIME 0 and OS 3, Unix), as
CPython's zlib.compress(wbits=31) writes it on Linux.

_ZlibDecompressor is zlib.decompressobj's inflater with CPython's interface for it (the one the compression package's
DecompressReader drives): the input it hasn't consumed kept inside, needs_input, and EOFError past the end. Its
inflater may hold back input zlib's would have consumed when max_length stops it, so needs_input can be false a call
earlier than CPython's; the output is the same.
"""

import zlib
from operator import index as _index

__all__ = ["Compress", "compressobj", "compress", "_ZlibDecompressor"]

# (zlib's pending buffer at the default memLevel, whose room a stored block at level 0 fills with its header: 5 bytes,
# so 65,531 of data, or 6 after a Z_PARTIAL_FLUSH that holds back 6 or 7 bits)
_PENDING = 65536


def _room(bits):
    # (deflate_stored's MIN(pending_buf_size - have, MAX_STORED), have = (bi_valid + 42) >> 3)
    return _PENDING - ((bits + 42) >> 3)
# (compressobj's zdict not given: CPython's is a Py_buffer with no default, so None is a TypeError)
_NODICT = object()


def _framing(wbits):
    # (deflate's windows, as zlib's deflateInit2 takes them: 8..15 a zlib stream (8 read as 9), -9..-15 raw deflate,
    # 25..31 gzip; None for any other)
    if 8 <= wbits <= 15:
        return "zlib"
    if -15 <= wbits <= -9:
        return "raw"
    if 25 <= wbits <= 31:
        return "gzip"
    return None


def _special(obj, name):
    # (a special method as CPython looks one up: on the type, bound by its descriptor, so a staticmethod isn't given obj;
    # None when no class defines it)
    for klass in type(obj).__mro__:
        if name in klass.__dict__:
            attr = klass.__dict__[name]
            get = getattr(type(attr), "__get__", None)
            return attr if get is None else get(attr, obj, type(obj))
    return None


def _buffer(data):
    # (a C-contiguous bytes-like object's bytes, as zlib's Py_buffer argument takes it, or CPython's errors; a
    # Python-level exporter (PEP 688, a bytes subclass's own too) through its __buffer__(0), the view released after
    # with __release_buffer__)
    export = _special(data, "__buffer__")
    if export is not None:
        try:
            view = export(0)
        except AttributeError as e:
            # (Sagebrush's bytes, bytearray and memoryview have no __buffer__ of their own, so a subclass's delegation
            # to it, super().__buffer__(flags), fails here: CPython's gives the object's own buffer, which memoryview()
            # below takes)
            if not isinstance(data, (bytes, bytearray, memoryview)) \
                    or str(e) != "'super' object has no attribute '__buffer__'":
                raise
            export = None
    if export is not None:
        if type(view) is not memoryview:
            raise TypeError("__buffer__ returned non-memoryview object")
        # (refused as CPython's slot_bf_getbuffer refuses it: with no release)
        if not view.c_contiguous:
            raise BufferError("memoryview: underlying buffer is not C-contiguous")
        try:
            return view.tobytes()
        finally:
            release = _special(data, "__release_buffer__")
            if release is not None:
                # (an exception from it is CPython's unraisable one: reported there, the result kept; Sagebrush has no
                # unraisable hook, so it is dropped, as the runtime's own buffer reads do; a KeyboardInterrupt goes on)
                try:
                    release(view)
                except KeyboardInterrupt:
                    raise
                except BaseException:
                    pass
    if isinstance(data, str):
        raise TypeError("a bytes-like object is required, not 'str'")
    try:
        view = memoryview(data)
    except TypeError:
        raise TypeError("a bytes-like object is required, not '%s'" % type(data).__name__) from None
    if not view.c_contiguous:
        raise BufferError("memoryview: underlying buffer is not C-contiguous")
    return view.tobytes()


def _int(x):
    # (an integer by __index__ that fits a C int, as zlib's int arguments take it)
    x = _index(x)
    if not -0x80000000 <= x <= 0x7FFFFFFF:
        raise OverflowError("Python int too large to convert to C int")
    return x


def _zdict(zdict):
    # (zdict's bytes, as zlib's dictionary reads its buffer when it needs it: a class's __buffer__ (PEP 688) too, then
    # _buffer's errors, and a released memoryview's ValueError)
    exporter = getattr(type(zdict), "__buffer__", None)
    if exporter is not None and type(zdict) not in (bytes, bytearray, memoryview):
        zdict = exporter(zdict, 0)
    return _buffer(zdict)


def _zdict_ok(zdict):
    # (CPython's PyObject_CheckBuffer: a type that exports a buffer, whatever its layout or state)
    if isinstance(zdict, memoryview) or getattr(type(zdict), "__buffer__", None) is not None:
        return True
    try:
        memoryview(zdict)
    except TypeError:
        return False
    return True


def _rank(flush):
    # (zlib's RANK: the flush modes in order of strength, Z_BLOCK between Z_NO_FLUSH and Z_PARTIAL_FLUSH)
    return flush * 2 - (9 if flush > 4 else 0)


def _stored(data, final, bits=0):
    # (data as stored blocks: each of at most _room bytes, the last one final when final is true; no data, one
    # block. bits: how many bits, all 0, the last byte before holds back (a Z_PARTIAL_FLUSH's): the first block's
    # three header bits follow them, then zeros to a byte's end)
    out = bytearray()
    n = len(data)
    start = 0
    while True:
        size = min(_room(bits), n - start)
        last = start + size >= n
        out += ((1 if (final and last) else 0) << bits).to_bytes((bits + 10) // 8, "little")
        bits = 0
        out += size.to_bytes(2, "little") + (size ^ 0xFFFF).to_bytes(2, "little")
        out += data[start:start + size]
        start += size
        if last:
            return bytes(out)


class Compress:
    """A compression object, as zlib.compressobj() returns: compress() gives the stream's bytes made so far, flush()
    the rest (Z_FINISH ends the stream; Z_SYNC_FLUSH and Z_FULL_FLUSH end it at a byte boundary, with an empty
    stored block)."""

    def __init__(self, level=-1, method=8, wbits=15, memLevel=8, strategy=0, zdict=_NODICT):
        # (each an integer, by __index__, that fits a C int, as zlib's C arguments, and zdict a bytes-like object (None
        # too is refused); then deflateInit2's checks)
        level, method, wbits, memLevel, strategy = _int(level), _int(method), _int(wbits), _int(memLevel), _int(strategy)
        zdict = None if zdict is _NODICT else _buffer(zdict)
        kind = _framing(wbits)
        if kind is None or method != zlib.DEFLATED or not 1 <= memLevel <= 9 or not 0 <= strategy <= 4 \
                or not -1 <= level <= 9:
            raise ValueError("Invalid initialization option")
        # (a preset dictionary, as zlib's deflateSetDictionary: none for a gzip stream, even an empty one; the stored
        # blocks written here never refer back into it, so it changes only a zlib header: FDICT and the dictionary's
        # Adler-32 after it, when the dictionary is not empty. A raw stream takes it with no mark.)
        if zdict is not None and kind == "gzip":
            raise ValueError("Invalid dictionary")
        self._kind = kind
        # (a zlib header's CMF: deflate with the window wbits asks for, as zlib's (8 is 9); FLG's FLEVEL as zlib's
        # deflate.c sets it (RFC 1950: 0 for levels 0 and 1 and the Huffman-only, RLE and fixed strategies, 1 for 2..5, 2
        # for 6 and the default, 3 for 7..9), FDICT with a non-empty dictionary, and its FCHECK bits make the pair a
        # multiple of 31)
        w = max(abs(wbits) & 15, 9)
        cmf = ((w - 8) << 4) | 8
        lv = 6 if level == -1 else level
        flg = (0 if (lv < 2 or strategy >= 2) else 1 if lv < 6 else 2 if lv == 6 else 3) << 6
        if zdict:
            flg |= 0x20
        # (FCHECK as zlib's deflate.c computes it, 31 - header % 31 with no outer % 31: a pair that is already a
        # multiple of 31 gets 31, 0x3f with FDICT and FLEVEL 0)
        flg |= 31 - (cmf * 256 + flg) % 31
        self._zhead = bytes((cmf, flg)) + (zlib.adler32(zdict).to_bytes(4, "big") if zdict else b"")
        # (zlib's deflate.c: XFL 2 for level 9, 4 for the fastest levels and strategies, else 0)
        self._xfl = 2 if level == 9 else 4 if (0 <= level <= 1 or strategy >= 2) else 0
        self._pending = bytearray()
        self._started = False
        self._finished = False
        # (bits of the stream not written yet, always 0 ones: a Z_PARTIAL_FLUSH ends within a byte)
        self._bits = 0
        # (the rank of the last flush deflate was given, zlib's RANK: -4 none yet (its -2), 0 after compress(); with no
        # data since, a flush of no higher rank does nothing)
        self._last = _rank(-2)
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

    def compress(self, *args, **kwargs):
        # (positional only, with C's messages)
        if kwargs or len(args) != 1:
            raise TypeError("compress() takes exactly 1 positional argument (%d given)" % len(args))
        data = _buffer(args[0])
        if self._finished:
            raise zlib.error("Error -2 while compressing data: inconsistent stream state")
        self._take(data)
        self._last = 0
        out = bytearray(self._header())
        # (only whole blocks before a flush: the rest waits for more data, as zlib's buffer does)
        while len(self._pending) > (room := _room(self._bits)):
            out += _stored(bytes(self._pending[:room]), False, self._bits)
            self._bits = 0
            del self._pending[:room]
        return bytes(out)

    def flush(self, *args, **kwargs):
        # (positional only, with C's messages)
        if kwargs:
            raise TypeError("flush() got an unexpected keyword argument '%s'" % next(iter(kwargs)))
        if len(args) > 1:
            raise TypeError("flush expected at most 1 argument, got %d" % len(args))
        mode = _int(args[0]) if args else zlib.Z_FINISH
        if mode == zlib.Z_NO_FLUSH:
            return b""
        # (deflate's flush modes: Z_PARTIAL_FLUSH, Z_SYNC_FLUSH, Z_FULL_FLUSH, Z_FINISH and Z_BLOCK; any other is
        # zlib's stream error)
        if self._finished or not zlib.Z_PARTIAL_FLUSH <= mode <= zlib.Z_BLOCK:
            raise zlib.error("Error -2 while flushing: inconsistent stream state")
        out = bytearray(self._header())
        if mode == zlib.Z_FINISH:
            out += _stored(bytes(self._pending), True, self._bits)
            self._bits = 0
            del self._pending[:]
            if self._kind == "zlib":
                out += self._check.to_bytes(4, "big")
            elif self._kind == "gzip":
                out += self._check.to_bytes(4, "little") + (self._size & 0xFFFFFFFF).to_bytes(4, "little")
            self._finished = True
            return bytes(out)
        # (the other flushes: the data so far, then what zlib's deflate ends each with: nothing for Z_BLOCK, an empty
        # block of the fixed codes for Z_PARTIAL_FLUSH, an empty stored block for the rest; no flush does anything
        # when it is no higher than the last.
        # deflate records the mode even when it does nothing, so a weaker flush between lets a stronger one write again)
        last, self._last = self._last, _rank(mode)
        if self._last <= last:
            return bytes(out)
        if self._pending:
            out += _stored(bytes(self._pending), False, self._bits)
            self._bits = 0
            del self._pending[:]
        if mode == zlib.Z_PARTIAL_FLUSH:
            # (zlib's _tr_align: the header bits 0, 1, 0, then the 7 zero bits that end the block; whole bytes written)
            n = self._bits + 10
            out += (2 << self._bits).to_bytes(3, "little")[:n // 8]
            self._bits = n % 8
        elif mode != zlib.Z_BLOCK:
            out += _stored(b"", False, self._bits)
            self._bits = 0
        return bytes(out)

    # (positional only, with C's messages and signatures: self taken from args, so that self= is an argument too)
    def copy(*args, **kwargs):
        """Return a copy of the compression object."""
        if len(args) != 1 or kwargs:
            raise TypeError("copy() takes no arguments")
        return args[0]._copy()

    copy.__text_signature__ = "($self, /)"

    def __copy__(*args, **kwargs):
        if len(args) != 1 or kwargs:
            raise TypeError("__copy__() takes no arguments")
        return args[0]._copy()

    __copy__.__text_signature__ = "($self, /)"

    def __deepcopy__(*args, **kwargs):
        given = len(args) - 1 + len(kwargs)
        if given > 1:
            raise TypeError("__deepcopy__() takes at most 1 argument (%d given)" % given)
        if len(args) != 2:
            raise TypeError("__deepcopy__() takes exactly 1 positional argument (%d given)" % (len(args) - 1))
        return args[0]._copy(args[1])

    __deepcopy__.__text_signature__ = "($self, memo, /)"

    def _copy(self, memo=None):
        # (an independent compressor in the same state, made as the generic copies make it (copy.copy's or
        # copy.deepcopy's reconstruction from __reduce_ex__(4), so a subclass keeps its class, slots and __getnewargs__,
        # and a deep copy deep-copies its attributes), with pending bytes of its own; a finished stream has none, as
        # zlib's deflateEnd frees it)
        if self._finished:
            raise ValueError("Inconsistent stream state")
        import copy
        if memo is None:
            new = copy._reconstruct(self, None, *self.__reduce_ex__(4))
        else:
            # (deep-copied through a copy of the memo: CPython's __deepcopy__ adds nothing to the caller's memo, so a
            # later copy.deepcopy with that memo makes the then-current state (an entry for self's __dict__ left by an
            # earlier copy would hand back that copy's old state), and copy.deepcopy records its own; the caller's
            # entries are still used)
            new = copy._reconstruct(self, dict(memo) if isinstance(memo, dict) else memo, *self.__reduce_ex__(4))
        new._pending = bytearray(self._pending)
        return new


Compress.__module__ = "zlib"


def compressobj(level=-1, method=8, wbits=15, memLevel=8, strategy=0, zdict=_NODICT):
    return Compress(level, method, wbits, memLevel, strategy, zdict)


def compress(data, level=-1, wbits=15):
    data = _buffer(data)
    level, wbits = _int(level), _int(wbits)
    if not -1 <= level <= 9 or _framing(wbits) is None:
        raise zlib.error("Bad compression level")
    c = Compress(level, zlib.DEFLATED, wbits)
    return c.compress(data) + c.flush()


_READONLY = ("eof", "unused_data", "needs_input")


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
        wbits = _index(wbits)
        # (as CPython's: raw deflate's zdict read at once, as a bytes-like object; any other stream's only if it is a
        # buffer, unchecked here; the default, b"", or one that isn't a buffer, is no dictionary: a zlib stream that asks
        # for one is then zlib's Error 2, as decompressobj()'s)
        if -15 <= wbits <= -8:
            d = zlib.decompressobj(wbits, _zdict(zdict))
        elif (type(zdict) is bytes and not zdict) or not _zdict_ok(zdict):
            d = zlib.decompressobj(wbits)
        else:
            d = zlib.decompressobj(wbits, zdict)
        for name, value in (("_d", d), ("_tail", b""), ("_eof", False), ("_unused", b""), ("_needs", True)):
            object.__setattr__(self, name, value)

    # (its state is read-only, as CPython's members)
    eof = property(lambda self: self._eof, doc="True if the end-of-stream marker has been reached.")
    unused_data = property(lambda self: self._unused, doc="Data found after the end of the compressed stream.")
    needs_input = property(lambda self: self._needs, doc="True if more input is needed before more decompressed "
                                                         "data can be produced.")

    def __setattr__(self, name, value):
        if name in _READONLY:
            raise AttributeError("readonly attribute")
        object.__setattr__(self, name, value)

    def decompress(self, data, max_length=-1):
        data = _buffer(data)
        max_length = _index(max_length)
        if self._eof:
            raise EOFError("End of stream already reached")
        data = self._tail + data
        # (a bound of 0 or more is strict, 0 making no output while the header, empty blocks and the trailer are still
        # read, as zlib's; -1 is none)
        out = self._d._bounded(data, max_length) if max_length >= 0 else self._d.decompress(data)
        object.__setattr__(self, "_tail", self._d.unconsumed_tail)
        if self._d.eof:
            object.__setattr__(self, "_eof", True)
            object.__setattr__(self, "_unused", self._d.unused_data)
            object.__setattr__(self, "_needs", False)
        else:
            # (CPython's: input is needed once none is left unconsumed, as zlib's avail_in reaching 0, even when the
            # bound stopped the output; a stream that hasn't ended has more input to come)
            object.__setattr__(self, "_needs", not self._tail)
        return out


_ZlibDecompressor.__module__ = "zlib"
