# gzip (CPython 3.14.10's, unchanged) over Sagebrush's zlib streaming objects (lib/_zlib_stream.py) and
# io.BufferedReader (CPython's pure-Python one, in lib/_io_text.py): compared with CPython 3.14.10 line by line.
# Sagebrush's deflate writes stored blocks, so compressed bytes are printed only at level 0 for streams of one block,
# where they are CPython's exactly, and as headers; above level 0 the cases print what the bytes decompress to. The
# streams read here that carry compressed blocks are CPython's own (level 9), as hex.
import gzip
import io
import os
import tempfile
import zlib


def show(tag, f):
    try:
        print(tag, f())
    except Exception as e:
        print(tag, type(e).__name__, e)


# ---- zlib: the constants, compress() with a level and wbits, compressobj and its flush modes, _ZlibDecompressor
print("z1", [n for n in dir(zlib) if n.startswith("Z_") or n.startswith("DEF_")])
print("z1", zlib.Z_SYNC_FLUSH, zlib.Z_FULL_FLUSH, zlib.Z_FINISH, zlib.Z_NO_FLUSH, zlib.DEF_MEM_LEVEL, zlib.DEF_BUF_SIZE)
data = b"hello world " * 40
print("z2", zlib.compress(b"abc", 0, wbits=31).hex(), zlib.compress(b"abc", 0, -15).hex())
print("z2", zlib.compress(b"", level=0, wbits=-9).hex(), zlib.compress(b"x" * 70000, 0, 31)[-8:].hex())
# (a zlib header's FLEVEL, by level and strategy, and its window: issue 6372)
print("z2h", [zlib.compress(b"abc", level)[:2].hex() for level in range(-1, 10)], zlib.compress(b"abc")[:2].hex(),
      zlib.compress(bytearray(b"abc"))[:2].hex(), zlib.compress(b"", 6, 9)[:2].hex())
print("z2h", [zlib.compressobj(level).flush()[:2].hex() for level in range(-1, 10)])
print("z2h", [zlib.compressobj(level, 8, wbits, 8, strategy).flush()[:2].hex()
              for level in (-1, 0, 3, 6, 9) for wbits in (8, 12, 15) for strategy in range(5)])
for wbits in (9, 15, -9, -15, 25, 31):
    for level in (-1, 0, 1, 6, 9):
        show("z3 %d %d" % (wbits, level), lambda: zlib.decompress(zlib.compress(data, level, wbits), wbits) == data)
show("z4", lambda: zlib.compress(b"x", wbits=99))
show("z4", lambda: zlib.compress(b"x", 10))
show("z4", lambda: zlib.compress(b"x", wbits=16))
for args in ((10,), (-2,), (6, 9), (6, 8, 7), (6, 8, 32), (6, 8, 15, 0), (6, 8, 15, 10), (6, 8, 15, 8, 5)):
    show("z5 %r" % (args,), lambda: zlib.compressobj(*args) and "ok")
c = zlib.compressobj(0)
print("z6", (c.compress(b"abc") + c.flush(zlib.Z_SYNC_FLUSH) + c.compress(b"de") + c.flush()).hex())
c = zlib.compressobj(0, zlib.DEFLATED, -15)
print("z6", (c.compress(b"abc") + c.flush(zlib.Z_FULL_FLUSH) + c.flush()).hex())
c = zlib.compressobj(0, zlib.DEFLATED, 31)
print("z6", (c.compress(b"abc") + c.flush(zlib.Z_NO_FLUSH) + c.flush()).hex())
c = zlib.compressobj(6, zlib.DEFLATED, 31)
s = c.compress(data[:100]) + c.flush(zlib.Z_SYNC_FLUSH) + c.compress(data[100:]) + c.flush()
print("z7", zlib.decompress(s, 31) == data, s[:10].hex())
show("z7", lambda: c.compress(b"x"))
show("z7", lambda: c.flush())
for level in (-1, 0, 1, 2, 6, 9):
    for strategy in (0, 1, 2, 3, 4):
        print("z8", level, strategy, zlib.compressobj(level, 8, 31, 8, strategy).flush()[8])
cz = bytes.fromhex("78dacb48cdc9c95728cf2fca4951c818650f3b3600c4d8b361")
d = zlib._ZlibDecompressor()
print("z9", d.decompress(cz[:10], 5), d.needs_input, d.eof)
print("z9", len(d.decompress(b"", -1)), d.needs_input, d.eof)
print("z9", len(d.decompress(cz[10:] + b"XYZ")), d.eof, d.unused_data, d.needs_input)
show("z9", lambda: d.decompress(b"x"))
# (fed seven bytes at a time, and called with no input while it has more to give; at most 50 bytes a call)
d = zlib._ZlibDecompressor(-15)
raw = zlib.compress(data, 0, -15)
out, calls = b"", 0
while not d.eof:
    if d.needs_input:
        chunk, raw = raw[:7], raw[7:]
    else:
        chunk = b""
    part = d.decompress(chunk, 50)
    out += part
    calls += 1
    if len(part) > 50:
        print("z9 over the bound")
print("z9", out == data, d.unused_data)
# (a stream taken whole whose output is bounded: no input left, more output to come, so needs_input is false until
# the output is all given)
ca = bytes.fromhex("78daedc1010d000000c2a0acef5fc21c6e40010000000000000000c0bf019fbbcde3")
d = zlib._ZlibDecompressor()
first = d.decompress(ca, 100)
print("z10", len(first), d.needs_input, d.eof)
rest = [len(first)]
while not d.eof:
    rest.append(len(d.decompress(b"", 4000)))
    rest.append(d.needs_input)
print("z10", rest, d.eof)
# (fed one byte at a time when it asks for input, at most 100 bytes out a call: where zlib consumes a byte is its own,
# so only the output and the end are compared)
d = zlib._ZlibDecompressor()
log, src = [], ca
while not d.eof:
    if d.needs_input:
        part = d.decompress(src[:1], 100)
        src = src[1:]
    else:
        part = d.decompress(b"", 100)
    log.append(len(part))
    if len(part) > 100:
        print("z12 over the bound")
print("z12", sum(log), d.eof, d.unused_data)
# (past 65,535 bytes, more than one stored block: the blocks are split where Sagebrush's are, not zlib's, so only
# what they decompress to is compared)
big = zlib.compress(b"x" * 70000, 0, 31)
print("z11", zlib.decompress(big, 31) == b"x" * 70000, gzip.decompress(big) == b"x" * 70000)
c = zlib.compressobj(0)
big = c.compress(b"y" * 140000) + c.compress(b"z") + c.flush()
print("z11", zlib.decompress(big) == b"y" * 140000 + b"z")
d = zlib._ZlibDecompressor(wbits=31)
print("z9", d.decompress(zlib.compress(b"gz", 0, 31)), d.eof)

# ---- io.BufferedReader over a raw stream that gives at most three bytes a call
class Raw(io.RawIOBase):
    def __init__(self, d):
        self.d = d
        self.p = 0

    def readable(self):
        return True

    def readinto(self, b):
        n = min(len(b), 3, len(self.d) - self.p)
        b[:n] = self.d[self.p:self.p + n]
        self.p += n
        return n


r = io.BufferedReader(Raw(b"hello\nworld\nxyz"), 4)
print("b1", r.peek(1)[:1], r.read(2), r.readline(), r.read1(10), r.read(), r.read())
r = io.BufferedReader(Raw(b"abcdef"))
b = bytearray(4)
print("b2", r.readinto(b), b, r.readinto1(b), b)
r = io.BufferedReader(Raw(b"abcdefghij"), 2)
b = bytearray(7)
print("b2", r.readinto(b), b)
print("b3", list(io.TextIOWrapper(io.BufferedReader(Raw(b"l1\nl2\n")), encoding="utf-8")))
r = io.BufferedReader(io.BytesIO(b"0123456789"))
print("b4", r.read(3), r.tell(), r.seek(1), r.read(2), r.seekable(), r.readable(), r.writable(), type(r.raw).__name__)
show("b5", lambda: io.BufferedReader(Raw(b""), 0))
show("b5", lambda: io.BufferedReader())
show("b5", lambda: io.BufferedReader(io.BytesIO(), buffer_size=-1))
show("b5", lambda: io.BufferedReader(io.BytesIO(), 1, 2))
r = io.BufferedReader(io.BytesIO(b"x"))
r.close()
show("b6", lambda: r.read())
show("b6", lambda: r.peek())
show("b6", lambda: r.readinto(bytearray(1)))

# (readline: C's, a line found in the buffer; sizes, None, types, closed, and readlines over it)
r = io.BufferedReader(io.BytesIO(b"ab\ncdef\ng"))
print("b7", r.readline(), r.readline(2), r.readline(-1), r.readline(None), r.readline(), r.readline())
r = io.BufferedReader(io.BytesIO(b"ab\n"), 1)
print("b7", r.readline(), r.readline(0))
r = io.BufferedReader(io.BytesIO(b"xy" * 10 + b"\nz"), 3)
print("b7", r.readline(), r.readline(5), r.read())
for a in (1.5, "x", True):
    show("b7", lambda: io.BufferedReader(io.BytesIO(b"ab\n")).readline(a))
r = io.BufferedReader(io.BytesIO(b"x"))
r.close()
show("b7", lambda: r.readline())
r = io.BufferedReader(io.BytesIO(b"a\nb\nc"))
print("b7", list(r), r.readlines())
r = io.BufferedReader(io.BytesIO(b"a\nb\nc"))
print("b7", r.readlines(2))
r = io.BufferedReader(io.BytesIO(b"0123\n456"))
print("b7", r.read(2), r.readline(), r.tell(), r.readline(), r.tell())

# ---- gzip: compress and decompress, headers, members, errors
text = b"line one\nline two\n" * 30
for level in (0, 1, 6, 9):
    for mtime in (0, 123456789):
        g = gzip.compress(text, level, mtime=mtime)
        print("g1", level, mtime, g[:10].hex(), gzip.decompress(g) == text, len(g) if level == 0 else "-")
print("g2", gzip.compress(b"abc", 0).hex())
cg = bytes.fromhex("1f8b08000000000002ffcbc9cc4b55c8cf4be5ca01314acaf3218c519151112e00001ce67d1c020000")
print("g3", gzip.decompress(cg) == text, gzip.decompress(cg + gzip.compress(b"tail", 0)) [-4:])
print("g3", gzip.decompress(b""), gzip.decompress(cg + b"\x00" * 10) == text)
show("g4", lambda: gzip.decompress(cg[:-3]))
show("g4", lambda: gzip.decompress(b"\x1f\x8bXX"))
show("g4", lambda: gzip.decompress(cg + b"garbage!"))
show("g4", lambda: gzip.decompress(b"not gzip at all"))
show("g4", lambda: gzip.decompress(cg[:-8] + b"\x00\x00\x00\x00" + cg[-4:]))
show("g4", lambda: gzip.decompress(cg[:-4] + b"\x00\x00\x00\x00"))
print("g5", issubclass(gzip.BadGzipFile, OSError), gzip.READ, gzip.WRITE)

# ---- GzipFile over BytesIO and files: modes, text, lines, seeking, names
buf = io.BytesIO()
with gzip.GzipFile(fileobj=buf, mode="wb", compresslevel=0, mtime=0, filename="data.txt") as f:
    print("f1", f.write(b"alpha\nbeta\n"), f.write(memoryview(b"gamma\n")), f.mode, f.name, f.writable(), f.readable())
print("f1", buf.getvalue().hex())
buf.seek(0)
with gzip.GzipFile(fileobj=buf) as f:
    print("f2", f.mode, f.readable(), f.seekable(), f.peek(1)[:1], f.readline(), f.tell(), list(f))
    print("f2", f.seek(2), f.read(3), f.seek(0, io.SEEK_CUR), f.read1(4), f.mtime)
    show("f2", lambda: f.write(b"x"))
show("f3", lambda: f.read())
buf.seek(0)
with gzip.GzipFile(fileobj=io.BytesIO(buf.getvalue() + cg)) as f:
    print("f4", f.read() == b"alpha\nbeta\ngamma\n" + text)
d = tempfile.mkdtemp()
p = os.path.join(d, "x.csv.gz")
with gzip.open(p, "wt", encoding="utf-8") as f:
    print("f5", f.write("x,y\n1,2\n3,4\n"))
with gzip.open(p, "rt") as f:
    print("f5", repr(f.readline()), [line for line in f])
with gzip.open(p, "rb") as f:
    print("f5", f.read(), os.path.basename(f.name), f.mode)
with gzip.open(p, "at", encoding="utf-8", newline="") as f:
    f.write("5,6\r\n")
with gzip.open(p, "rt", newline="") as f:
    print("f6", f.read().splitlines(True))
with open(p, "rb") as raw:
    with gzip.open(raw) as f:
        print("f6", f.read()[-5:])
show("f7", lambda: gzip.open(p, "rbt"))
show("f7", lambda: gzip.open(p, "rb", encoding="utf-8"))
show("f7", lambda: gzip.open(p, "q"))
show("f7", lambda: gzip.open(123.5))
try:
    gzip.open(p, "xb")
except OSError as e:
    print("f7", type(e).__name__)  # (its message names the temporary path)
show("f7", lambda: gzip.GzipFile(fileobj=io.BytesIO(), mode="z"))
show("f7", lambda: gzip.GzipFile(fileobj=io.BytesIO(), mode="wb", compresslevel=12).write(b"x"))
with gzip.open(p, "wb", compresslevel=0) as f:
    f.write(b"")
with gzip.open(p) as f:
    print("f8", f.read(), f.read(1))
os.remove(p)
os.rmdir(d)
# (CPython's level-9 stream read through GzipFile seven bytes at a time, and by lines)
with gzip.GzipFile(fileobj=io.BytesIO(cg * 3)) as f:
    parts = []
    while True:
        b = f.read(7)
        if not b:
            break
        parts.append(b)
    print("f9", b"".join(parts) == text * 3, len(parts))
with gzip.GzipFile(fileobj=io.BytesIO(cg)) as f:
    print("f9", sum(1 for _ in f), f.tell())
show("f9", lambda: gzip.GzipFile(fileobj=io.BytesIO(cg[:-12])).read())


# ---- round 1 of review: zlib's argument checks, windows, flushes, read-only state and buffers (level 0 only where
# bytes are printed); BufferedReader's raw calls, argument conversion, non-blocking None and seeks, as C's; GzipFile's
# rejected reads, seeks and mtime guards (CPython 3.14.10's gzip.py)
def round1_zlib():
    def show(t, f):
        try: print(t, repr(f()))
        except Exception as e: print(t, type(e).__name__, e)
    d = zlib._ZlibDecompressor(); show("4", lambda: (d.decompress(bytes.fromhex('7801010300fcff616263024d0127'), 0), d.eof, d.needs_input, d.decompress(b'', -1), d.eof))
    show("10", lambda: zlib.compress(b'abc', wbits=None))
    for w in (-8, 24, 8, -9, 25, 16, 32, 7):
        show("11 c %d" % w, lambda: zlib.compress(b'abc', 0, w).hex())
        show("11 o %d" % w, lambda: zlib.compressobj(0, 8, w).flush().hex())
    show("12a", lambda: zlib.compressobj(method=8.0)); show("12b", lambda: zlib.compressobj(level=None)); show("12c", lambda: zlib._ZlibDecompressor(wbits=None))
    show("12e", lambda: zlib.compressobj().compress(data=b'x')); show("12f", lambda: zlib.compressobj().flush(mode=4))
    c = zlib.compressobj(0); show("13a", lambda: c.flush(-1)); show("13b", lambda: zlib.compressobj(0).flush(6)); show("13c", lambda: zlib.compressobj(0).flush(7))
    c = zlib.compressobj(0); c.compress(b'abc'); print("13d", c.flush(2).hex(), c.flush(2).hex(), c.flush(3).hex(), c.compress(b'd').hex(), c.flush(2).hex(), c.flush().hex())
    c = zlib.compressobj(0); print("13e", c.flush(2).hex(), c.flush(2).hex(), c.flush().hex())
    c = zlib.compressobj(0); print("13f", c.flush(0).hex(), c.compress(b'').hex(), c.flush(2).hex())
    # (a weaker flush that writes nothing still lowers the last flush's rank: a stronger one after it writes again)
    c = zlib.compressobj(0); c.compress(b'abc'); print("13g", c.flush(3).hex(), c.flush(2).hex(), c.flush(3).hex(), c.flush(1).hex(), c.flush(2).hex(), c.flush().hex())
    c = zlib.compressobj(0, 8, 31); c.compress(b'abc'); print("13h", c.flush(2).hex(), c.flush(1).hex(), c.flush(2).hex(), c.flush(0).hex(), c.flush(2).hex())
    for n in (16000, 16379, 16380, 16384, 30000, 32768, 65000, 65530, 65531, 65532, 65535):
        a = zlib.compress(b'x' * n, 0); g = gzip.compress(b'x' * n, 0)
        print("14", n, len(a) - n, len(g) - n)
    d = zlib._ZlibDecompressor(); print("15", type(d) is zlib._ZlibDecompressor, type(zlib.compressobj()), zlib._ZlibDecompressor.__module__)
    for a in ("eof", "unused_data", "needs_input"):
        show("15 set " + a, lambda: setattr(d, a, True))
    show("15 f", lambda: d.decompress(b'', 1.5)); show("15 n", lambda: d.decompress(b'', None)); show("15 kw", lambda: d.decompress(data=b'', max_length=1))
    show("16a", lambda: gzip.compress(memoryview(b'abc')[::2])); show("16b", lambda: zlib.compress(memoryview(b'abc')[::2]))
    show("16c", lambda: zlib.compressobj().compress(memoryview(b'abc')[::2])); show("16d", lambda: zlib.compress('abc'))


def round1_io():
    def show(t, f):
        try: print(t, repr(f()))
        except Exception as e: print(t, type(e).__name__, e)
    class Raw(io.RawIOBase):
        def __init__(s, d, step=100, none_at=()): s.d=d; s.p=0; s.step=step; s.calls=0; s.none_at=set(none_at); s.log=[]
        def readable(s): return True
        def readinto(s, b):
            s.calls += 1; s.log.append(len(b))
            if s.calls in s.none_at: return None
            n = min(len(b), s.step, len(s.d)-s.p); b[:n] = s.d[s.p:s.p+n]; s.p += n; return n
    class Idx:
        def __index__(s): return 3
    r = io.BufferedReader(io.BytesIO(b'abcdef')); show("3a", lambda: r.read(1.5)); print("3a", r.tell(), r.read())
    r = io.BufferedReader(io.BytesIO(b'abcdef')); show("3b", lambda: r.readinto(b'x' * 10)); print("3b", r.tell(), r.read())
    for m in ("read", "read1", "peek"):
        r = io.BufferedReader(io.BytesIO(b'abcdef')); show("9 " + m, lambda: getattr(r, m)(Idx()))
        r = io.BufferedReader(io.BytesIO(b'abcdef')); show("9n " + m, lambda: getattr(r, m)(None))
        r = io.BufferedReader(io.BytesIO(b'abcdef')); show("9s " + m, lambda: getattr(r, m)("x"))
    r = io.BufferedReader(io.BytesIO(b'abcdef')); show("9 readinto b''", lambda: r.readinto(b''))
    r = io.BufferedReader(io.BytesIO(b'abcdef')); show("9 readinto1 bytes", lambda: r.readinto1(b'xx'))
    for m in ("readinto", "readinto1"):  # (a writable buffer that isn't C-contiguous: C's read-write message, nothing read)
        for k, v in (("[::2]", memoryview(bytearray(6))[::2]), ("[::-1]", memoryview(bytearray(3))[::-1]),
                     ("empty [::2]", memoryview(bytearray(0))[::2]), ("int [::2]", memoryview(bytearray(16)).cast("i")[::2]),
                     ("readonly [::2]", memoryview(b'abcdef')[::2]), ("1 of [::2]", memoryview(bytearray(2))[::2])):
            r = io.BufferedReader(io.BytesIO(b'abcdef')); show("9c %s %s" % (m, k), lambda: getattr(r, m)(v)); print("9c", r.tell(), v.tolist())
    r = io.BufferedReader(io.BytesIO(b'abcdef')); show("9 read -2", lambda: r.read(-2)); show("9 read1 -1", lambda: r.read1(-1)); show("9 peek -5", lambda: r.peek(-5))
    raw = Raw(b'abcdefgh', none_at=(1,)); r = io.BufferedReader(raw); show("7a", lambda: r.readinto(bytearray(1)))
    raw = Raw(b'abcdefgh', none_at=(1,)); r = io.BufferedReader(raw); show("7b", lambda: r.readinto1(bytearray(1)))
    raw = Raw(b'abcdefgh', none_at=(1,)); r = io.BufferedReader(raw); show("7c", lambda: r.read(2)); show("7c2", lambda: r.read1(2)); show("7c3", lambda: r.peek(1))
    raw = Raw(b'abcdefgh', none_at=(1,)); r = io.BufferedReader(raw); show("7d", lambda: r.read())
    raw = Raw(b'abcdefgh'); r = io.BufferedReader(raw, 3); print("8a", r.read1(6), raw.log)
    raw = Raw(b'abcdefgh', 2); r = io.BufferedReader(raw, 5); print("8b", r.peek(1), r.peek(4), raw.log)
    raw = Raw(b'abcdefgh', 2); r = io.BufferedReader(raw, 5); print("8c", r.read1(1), r.read1(5), r.read1(), raw.log)
    raw = Raw(b'abcdefghij', 3); r = io.BufferedReader(raw, 4); b = bytearray(9); print("8e", r.readinto(b), b, raw.log)
    raw = Raw(b'abcdefghij', 3); r = io.BufferedReader(raw, 4); b = bytearray(9); print("8f", r.readinto1(b), b, raw.log)
    raw = Raw(b'abcdefghij', 3); r = io.BufferedReader(raw, 4); print("8g", r.peek(), r.read1(), raw.log)
    class NoSeek(io.RawIOBase):
        def __init__(s, d): s.b = io.BytesIO(d)
        def readable(s): return True
        def readinto(s, b): return s.b.readinto(b)
        def seekable(s): return False
        def tell(s): return s.b.tell()
    r = io.BufferedReader(NoSeek(b'abcdef')); show("5a", lambda: (r.read(4), r.seek(2), r.read(2)))
    r = io.BufferedReader(NoSeek(b'abcdef')); show("5b", lambda: (r.read(1), r.seek(1, 1), r.read(2), r.tell()))
    r = io.BufferedReader(io.BytesIO(b'abcdef')); r.read(2); show("5c", lambda: r.seek(1.0)); print("5c", r.tell())
    r = io.BufferedReader(io.BytesIO(b'abcdef')); r.read(2); show("5d", lambda: r.seek(1, 3)); show("5e", lambda: r.seek(-1)); show("5f", lambda: r.seek(0, 2)); print("5f", r.tell())
    r = io.BufferedReader(io.BytesIO(b'abcdef'), 4); print("5g", r.read(1), r.seek(3), r.read(1), r.seek(-2, 1), r.read(), r.tell())

    # (read past the buffer: whole blocks straight from the raw stream, then the buffer filled for the rest)
    raw = Raw(b'abcdefghijklmnop', 3); r = io.BufferedReader(raw, 4); print("8h", r.read(5), r.read(9), r.read(1), raw.log)


def round1_gzip():
    def show(t, f):
        try: print(t, repr(f()))
        except Exception as e: print(t, type(e).__name__, e)
    for mt in (-1, 2**32, 2**32 - 1, 0):
        show("2c %d" % mt, lambda: gzip.compress(b'x', 0, mtime=mt)[4:8].hex())
        def w():
            b = io.BytesIO()
            with gzip.GzipFile(fileobj=b, mode='wb', mtime=mt) as f: f.write(b'x')
            return b.getvalue()[4:8].hex()
        show("2w %d" % mt, w)
    g = gzip.compress(b'abcdef', 0)
    f = gzip.GzipFile(fileobj=io.BytesIO(g)); show("3a", lambda: f.read(1.5)); print("3a", f.tell(), f.read())
    f = gzip.GzipFile(fileobj=io.BytesIO(g)); show("3b", lambda: f.readinto(b'x' * 131073)); print("3b", f.tell(), f.read())
    f = gzip.GzipFile(fileobj=io.BytesIO(g)); show("3c", lambda: f.read1('x')); show("3d", lambda: f.peek(None)); print("3cd", f.tell(), f.read())
    class NoSeek(io.RawIOBase):
        def __init__(s, d): s.b = io.BytesIO(d)
        def readable(s): return True
        def readinto(s, b): return s.b.readinto(b)
        def seekable(s): return False
    f = gzip.GzipFile(fileobj=io.BufferedReader(NoSeek(g))); show("5a", lambda: (f.read(4), f.seek(2), f.read(2)))
    f = gzip.GzipFile(fileobj=io.BytesIO(g)); f.read(2); show("5b", lambda: f.seek(1.0)); print("5b", f.tell())
    f = gzip.GzipFile(fileobj=io.BytesIO(g)); print("5c", f.read(1), f.seek(4), f.read(), f.seek(0), f.read(3), f.seek(-1, 1), f.read())
    f = gzip.GzipFile(fileobj=io.BytesIO(g)); show("5d", lambda: f.seek(1, 2))


round1_zlib()
round1_io()
round1_gzip()


# ---- final round of review: _ZlibDecompressor with a bound of 0 reads the header, empty blocks and the trailer (an empty
# member ends, its unused data kept; a partial header still needs input), as zlib's
def round2_zlib():
    def st(d, out): return (out, d.eof, d.needs_input, d.unused_data)
    d = zlib._ZlibDecompressor(); print(st(d, d.decompress(bytes.fromhex('789c030000000001') + b'tail', 0)))
    d = zlib._ZlibDecompressor(); print(st(d, d.decompress(b'\x78', 0)))
    d = zlib._ZlibDecompressor(); print(st(d, d.decompress(b'\x78', 0)), st(d, d.decompress(bytes.fromhex('9c030000000001'), 0)))
    d = zlib._ZlibDecompressor(); g = bytes.fromhex('789c4b4c4a0600024d0127'); print(st(d, d.decompress(g, 0)), st(d, d.decompress(b'', 0)), st(d, d.decompress(b'', 2)), st(d, d.decompress(b'', -1)))
    d = zlib._ZlibDecompressor(31); e = gzip.compress(b'', 9); print(st(d, d.decompress(e + b'x', 0)))
    d = zlib._ZlibDecompressor(-15); print(st(d, d.decompress(bytes.fromhex('0300') + b'rest', 0)))
    d = zlib._ZlibDecompressor(); print(st(d, d.decompress(bytes.fromhex('789c03'), 0)), st(d, d.decompress(bytes.fromhex('0000000001'), 0)))


round2_zlib()


# ---- compressobj(zdict=): a preset dictionary marks a zlib header (FDICT, the dictionary's Adler-32 after it; FCHECK 31
# for a 15-bit window), none when it is empty, nothing in a raw stream; refused for gzip, even empty, and not None; the
# argument checks in CPython's order (level 0 only where bytes are printed)
def round3_zdict():
    for w in (15, 9, 8, -15, -9):
        for zd in (b"abc", b"", bytearray(b"x" * 40000), memoryview(b"dict")):
            show("zd1 %d %d" % (w, len(zd)), lambda: zlib.compressobj(0, 8, w, zdict=zd).flush().hex())
    c = zlib.compressobj(0, zdict=b"d"); print("zd2", (c.compress(b"ab") + c.flush(2) + c.compress(b"c") + c.flush()).hex())
    c = zlib.compressobj(0, 8, 15, 8, 0, b"abc"); print("zd2", c.compress(b"hello").hex(), c.flush().hex())
    for zd in (b"abc", b""):
        show("zd3 %d" % len(zd), lambda: zlib.compressobj(0, 8, 31, zdict=zd))
    for zd in (None, "abc", 5, memoryview(b"abcd")[::2]):
        show("zd4 %r" % type(zd).__name__, lambda: zlib.compressobj(zdict=zd))
    show("zd5", lambda: zlib.compressobj(level=99, zdict="abc"))
    show("zd5", lambda: zlib.compressobj(level=99, wbits=31, zdict=b"a"))
    show("zd5", lambda: zlib.compressobj(level="x", zdict="abc"))
    show("zd6", lambda: zlib.compressobj(6, zdict=b"abc").flush()[2:6].hex())


round3_zdict()


# ---- round 1 of review: a Python-level buffer exporter (PEP 688; a bytes subclass's own __buffer__ wins over its
# bytes) for zdict and data, released after; integer arguments past a C int an OverflowError before zdict's check
def round4_zlib():
    class D(bytes):
        def __buffer__(self, flags): print("zb buffer", flags); return memoryview(b"abc")
        def __release_buffer__(self, view): print("zb release")
    class P:
        def __buffer__(self, flags): return memoryview(b"abc")
    class N:
        def __buffer__(self, flags): return b"abc"
    class S:
        def __buffer__(self, flags): return memoryview(b"abcd")[::2]
    show("zb1", lambda: zlib.compressobj(0, zdict=D(b"xyz")).flush().hex())
    show("zb1", lambda: zlib.compressobj(0, zdict=P()).flush().hex())
    show("zb2", lambda: zlib.compressobj(zdict=N()))
    show("zb2", lambda: zlib.compressobj(zdict=S()))
    c = zlib.compressobj(0); show("zb3", lambda: (c.compress(D(b"xyz")) + c.compress(P()) + c.flush()).hex())
    show("zb4", lambda: zlib.compress(D(b"xyz"), 0).hex()); show("zb4", lambda: zlib.compress(P(), 0, -15).hex())
    show("zb4", lambda: zlib.decompress(zlib.compress(D(b"xyz"))))
    for k in ("level", "method", "wbits", "memLevel", "strategy"):
        for v in (2**31, -2**31 - 1, 2**31 - 1, -2**31, 2**64):
            show("zi1 %s %d" % (k, v), lambda: zlib.compressobj(**{k: v, "zdict": "abc"}))
    show("zi2", lambda: zlib.compressobj(level=2**31))
    show("zi2", lambda: zlib.compress(b"x", 2**31)); show("zi2", lambda: zlib.compress(b"x", 1, -2**31 - 1))
    show("zi2", lambda: zlib.compress(b"x", 2**31 - 1))
    show("zi3", lambda: zlib.compressobj(0).flush(2**31)); show("zi3", lambda: zlib.compressobj(0).flush(2**31 - 1))


round4_zlib()


# ---- round 2 of review: a subclass's __buffer__ delegating to bytes' own (super()), a staticmethod __buffer__ and
# __release_buffer__ (not given the object), and an exception from __release_buffer__ (CPython's unraisable one, on
# stderr: the result kept)
def round5_zlib():
    class D1(bytes):
        def __buffer__(self, flags): return super().__buffer__(flags)
    class D2(bytes):
        __buffer__ = staticmethod(lambda flags: memoryview(b"abc"))
    class D3(bytes):
        def __buffer__(self, flags): return memoryview(b"abc")
        __release_buffer__ = staticmethod(lambda view: print("zr release", type(view).__name__))
    class D4(bytes):
        def __buffer__(self, flags): return memoryview(b"abc")
        def __release_buffer__(self, view): raise RuntimeError("release failed")
    for D in (D1, D2, D3, D4):
        n = D.__name__
        show("zr1 " + n, lambda: zlib.decompress(zlib.compress(D(b"abc"))))
        show("zr2 " + n, lambda: zlib.compress(D(b"xyz"), 0).hex())
        c = zlib.compressobj(0); show("zr3 " + n, lambda: (c.compress(D(b"xyz")) + c.flush()).hex())
        show("zr4 " + n, lambda: zlib.compressobj(0, zdict=D(b"xyz")).flush().hex())


round5_zlib()


# ---- #6401: BufferedReader's parameters are positional-only, C's: a keyword is refused before anything else (a
# subclass's call obj.m(...) names the defining class, as CPython does); truncate's message is C's older parser's;
# positional calls unchanged
def round3_keywords():
    class R(io.BufferedReader): pass
    def br(): return io.BufferedReader(io.BytesIO(b'abc\ndef'))
    for name, a, kw in (('read', (), {'size': 2}), ('read', (1,), {'size': 2}), ('read', (), {'n': 2}), ('peek', (), {'size': 1}),
                        ('read1', (), {'size': 1}), ('readline', (), {'size': 1}), ('seek', (0,), {'whence': 0}),
                        ('seek', (), {'pos': 0}), ('seek', (), {}), ('truncate', (), {'pos': 0}), ('truncate', (0,), {'pos': 0}),
                        ('truncate', (), {'x': 1, 'y': 2}), ('read', (2,), {}), ('peek', (1,), {}), ('read1', (1,), {}),
                        ('readline', (1,), {}), ('seek', (1, 0), {})):
        show('6401 ' + name + repr((a, kw)), lambda: getattr(br(), name)(*a, **kw))
    show('6401 subclass', lambda: R(io.BytesIO(b'abc')).read(size=1))
    show('6401 subclass seek', lambda: R(io.BytesIO(b'abc')).seek(target=0))


round3_keywords()


# ---- #6401 review: keywords refused before the argument count (a keyword named self too, in truncate); readinto and
# readinto1 refuse a keyword without reading; inspect's binding refuses what the method refuses; an unbound call
def round4_keywords():
    def br(): return io.BufferedReader(io.BytesIO(b'abc'))
    def ty(f):
        try: return len(f().arguments)
        except Exception as e: return type(e).__name__
    show('6401b read(1, 2, size=3)', lambda: br().read(1, 2, size=3))
    show('6401b seek(1, 2, 3, whence=0)', lambda: br().seek(1, 2, 3, whence=0))
    show('6401b read(1, 2)', lambda: br().read(1, 2))
    show('6401b seek(1, 2, 3)', lambda: br().seek(1, 2, 3))
    show('6401b truncate(self=0)', lambda: br().truncate(self=0))
    show('6401b truncate(0, self=0)', lambda: br().truncate(0, self=0))
    for m in ('readinto', 'readinto1'):
        r = br(); buf = bytearray(2)
        show('6401b ' + m + '(b=)', lambda: getattr(r, m)(b=buf))
        print('6401b', m, buf, r.tell())
        show('6401b ' + m + '()', lambda: getattr(r, m)())
        show('6401b ' + m + '(buf, buf)', lambda: getattr(r, m)(buf, buf))
        show('6401b ' + m + '(buf)', lambda: (getattr(r, m)(buf), bytes(buf)))
    import inspect
    r = br()
    print('6401b bind', ty(lambda: inspect.signature(r.read).bind(size=1)), ty(lambda: inspect.signature(r.read).bind(1, 2)),
          ty(lambda: inspect.signature(r.read).bind(1)), ty(lambda: inspect.signature(r.readinto).bind(bytearray(1), extra=0)),
          ty(lambda: inspect.signature(r.seek).bind()), ty(lambda: inspect.signature(r.truncate).bind(1, 2)))
    show('6401b unbound', lambda: io.BufferedReader.read())


round4_keywords()


# ---- Compress.copy(), __copy__ and __deepcopy__ (#6375): an independent compressor in the same state (its header,
# pending data, check, size and last flush); after the stream's end, ValueError
def round3_copy():
    import copy
    Compress = type(zlib.compressobj())
    c = zlib.compressobj(0); h = c.compress(b'abc'); d = c.copy()
    print("c1", type(d) is Compress, d is c, (h + c.flush()).hex(), (h + d.compress(b'def') + d.flush()).hex())
    c = zlib.compressobj(); h = c.compress(b'abc'); d = c.copy()
    print("c2", zlib.decompress(h + c.flush()), zlib.decompress(h + d.compress(b'def') + d.flush()))
    for w in (15, -15, 31):
        c = zlib.compressobj(0, 8, w); d = c.copy()
        print("c3 %d" % w, c.flush().hex(), d.compress(b'xy').hex(), d.flush().hex())
    c = zlib.compressobj(6, 8, 31); h = c.compress(data) + c.flush(zlib.Z_SYNC_FLUSH); d = copy.copy(c); e = copy.deepcopy(c)
    print("c4", type(d) is Compress, type(e) is Compress, d.flush(zlib.Z_SYNC_FLUSH), e.flush(zlib.Z_FULL_FLUSH).hex())
    print("c4", gzip.decompress(h + c.compress(b'1') + c.flush()) == data + b'1', gzip.decompress(h + d.compress(b'2') + d.flush())
          == data + b'2', gzip.decompress(h + e.compress(b'3') + e.flush())[-14:])
    c = zlib.compressobj(0, 8, -15); h = c.compress(b'q' * 70000); d = c.copy().copy()
    print("c5", len(h), c.flush() == d.flush())
    c = zlib.compressobj(); c.compress(b'x'); show("c6a", lambda: c.copy(1)); show("c6b", lambda: c.__copy__(1))
    show("c6c", lambda: c.__deepcopy__()); show("c6d", lambda: c.copy(x=1)); show("c6e", lambda: type(c.__deepcopy__({})))
    c.flush(zlib.Z_FULL_FLUSH); show("c7a", lambda: type(c.copy()))
    c.flush(); show("c7b", lambda: c.copy()); show("c7c", lambda: copy.copy(c)); show("c7d", lambda: copy.deepcopy(c))
    print("c8", Compress.copy.__doc__, Compress.__name__, Compress.__module__)
    # (each copy has its own pending data: the original finished first, the copy then goes on)
    for tag, f in (("c9a", lambda c: c.copy()), ("c9b", copy.copy), ("c9c", copy.deepcopy)):
        c = zlib.compressobj(0, 8, 31); h = c.compress(b'prefix'); d = f(c); t = c.flush()
        print(tag, (h + t).hex(), gzip.decompress(h + d.compress(b'-copy') + d.flush()))
    c = zlib.compressobj()
    show("c10a", lambda: c.__deepcopy__(1, 2)); show("c10b", lambda: c.__deepcopy__(1, x=2)); show("c10c", lambda: c.__deepcopy__(memo={}))
    show("c10d", lambda: c.copy(self=c)); show("c10e", lambda: c.__copy__(self=c))
    import inspect
    print("c11", inspect.signature(c.copy), inspect.signature(c.__copy__), inspect.signature(c.__deepcopy__))
    # (a direct __deepcopy__ call leaves no memo entry for the compressor: a later copy.deepcopy with that memo copies the
    # state then, and records it)
    c = zlib.compressobj(0); h = c.compress(b'prefix'); memo = {}; early = c.__deepcopy__(memo); more = c.compress(b'-later')
    late = copy.deepcopy(c, memo)
    print("c12", early is late, zlib.decompress(h + more + late.flush()), zlib.decompress(h + early.flush()), copy.deepcopy(c, memo) is late)


round3_copy()


# ---- #6396: a write takes a C-contiguous bytes-like object only; a strided or reversed memoryview is CPython's
# BufferError (from GzipFile, BufferedWriter, BytesIO and a file's write, and BytesIO's initial bytes), not its bytes
def round3_contiguous():
    views = [("[::2]", memoryview(b"abc")[::2]), ("[::-1]", memoryview(b"abcd")[::-1]), ("empty [::2]", memoryview(b"")[::2]),
             ("one [::2]", memoryview(b"a")[::2]), ("[1:3]", memoryview(b"abcd")[1:3]), ("bytearray [::3]", memoryview(bytearray(b"abcdef"))[::3])]
    for name, v in views:
        b = io.BytesIO(); g = gzip.GzipFile(fileobj=b, mode="wb")
        show("c1 gzip %s" % name, lambda: g.write(v)); g.close(); print("c1 gzip %s" % name, gzip.decompress(b.getvalue()))
        w = io.BytesIO(); show("c2 BufferedWriter %s" % name, lambda: io.BufferedWriter(w).write(v))
        r = io.BytesIO(b"xy"); show("c3 BytesIO %s" % name, lambda: r.write(v)); print("c3 BytesIO %s" % name, r.getvalue())
        show("c4 BytesIO() %s" % name, lambda: io.BytesIO(v).getvalue())
        show("c5 writelines %s" % name, lambda: io.BytesIO().writelines([b"a", v]))
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "f")
            with open(p, "wb") as f:
                show("c6 file %s" % name, lambda: f.write(v))
            with open(p, "ab", buffering=0) as f:
                show("c6 raw file %s" % name, lambda: f.write(v))
            with open(p, "rb") as f:
                print("c6 %s" % name, f.read())
    for x in (None, "x", 5, [1], bytearray(b"q")):
        show("c7 BytesIO(%r)" % (x,), lambda: io.BytesIO(x).getvalue())


round3_contiguous()


# ---- #6396 review: open(F, M).write(S) as a statement (the compiler's open-once site) refuses a strided view too, the
# file left as the open made it; a PEP 688 exporter (__buffer__, and __release_buffer__ after) is a bytes-like object
# for BytesIO and a write, its view C-contiguous; a BytesIO re-init is emptied before its argument is checked
def round4_review():
    with tempfile.TemporaryDirectory() as d:
        p = os.path.join(d, "f")
        for mode in ("ab", "wb", "a", "w"):
            with open(p, "wb") as f:
                f.write(b"seed")
            try:
                n = open(p, mode).write(memoryview(b"abcdef")[::2])
                print("r1", mode, n)
            except Exception as e:
                print("r1", mode, type(e).__name__, e)
            with open(p, "rb") as f:
                print("r1", mode, f.read())
            n = open(p, "ab").write(memoryview(b"abcdef")[1:3])
            with open(p, "rb") as f:
                print("r1", mode, n, f.read())

    class E:
        def __init__(s, r): s.r = r
        def __buffer__(s, flags): print("r2 __buffer__", flags); return s.r
        def __iter__(s): return iter(b"it")

    class R(E):
        def __release_buffer__(s, v): print("r2 __release_buffer__", v.tobytes())

    for tag, r in (("ok", memoryview(b"ok")), ("[::2]", memoryview(b"abcd")[::2]), ("bytes", b"xy"), ("rw", memoryview(bytearray(b"rw")))):
        for cls in (E, R):
            show("r2 BytesIO %s %s" % (cls.__name__, tag), lambda: io.BytesIO(cls(r)).getvalue())
            show("r2 write %s %s" % (cls.__name__, tag), lambda: io.BytesIO().write(cls(r)))
            show("r2 BufferedWriter %s %s" % (cls.__name__, tag), lambda: io.BufferedWriter(io.BytesIO()).write(cls(r)))

    class K:
        def __buffer__(s, flags): raise KeyError("k")
    show("r2 raises", lambda: io.BytesIO().write(K()))

    for arg in (memoryview(b"abcd")[::2], 5, "x", None, b"new"):
        b = io.BytesIO(b"old"); b.seek(2)
        show("r3 %s" % ("view" if isinstance(arg, memoryview) else repr(arg)), lambda: b.__init__(arg))
        print("r3", b.tell(), b.getvalue())
    b = io.BytesIO(b"old"); b.close(); show("r3 closed", lambda: b.__init__(5)); show("r3 closed", lambda: b.getvalue())
    show("r3 closed", lambda: b.__init__(b"x")); print("r3 closed", b.closed, b.getvalue())


round4_review()


# ---- final review of #6396: a subclass of list, tuple, int, str, float, complex, dict or set with __buffer__ is a
# buffer exporter (BytesIO's init, re-init and write, BufferedWriter's write); the plain types stay refused
def round5_review():
    def mk(base, *a): return type("X" + base.__name__, (base,), {"__buffer__": lambda self, flags: memoryview(b"ok")})(*a)
    for base, a in ((list, (b"ok",)), (tuple, ((1,),)), (int, (5,)), (str, ("s",)), (float, (1.5,)), (complex, (1j,)), (dict, ()), (set, ())):
        show("x1 BytesIO %s" % base.__name__, lambda: io.BytesIO(mk(base, *a)).getvalue())
        s = io.BytesIO(b"old"); s.seek(2); show("x2 reinit %s" % base.__name__, lambda: (s.__init__(mk(base, *a)), s.tell(), s.getvalue()))
        s = io.BytesIO(); show("x3 write %s" % base.__name__, lambda: (s.write(mk(base, *a)), s.getvalue()))
        w = io.BytesIO(); show("x4 BufferedWriter %s" % base.__name__, lambda: (io.BufferedWriter(w).write(mk(base, *a))))
        show("x5 plain %s" % base.__name__, lambda: io.BytesIO(base(*a)).getvalue())


round5_review()
