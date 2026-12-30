# Audit B1428 (struct, P1 #3-#8) as CPython 3.14.10: a float field's argument as PyFloat_AsDouble reads it (an int
# subclass's own __float__, an invalid hook or any error from it struct.error), pack_into's region zeroed before it is
# packed, its offset an index (a float refused, an __index__ taken), binary16 rounded once from the double, and its
# overflow at the rounding boundary. test/struct-audit.test.ts; the .out is CPython's.
import struct, math
n = float.fromhex('-nan')
def show(label, f):
    try:
        r = f()
        print(label, r.hex() if isinstance(r, (bytes, bytearray)) else repr(r))
    except Exception as e: print(label, type(e).__name__, e)
class I(int):
    def __float__(self): return n
show("3 int subclass __float__", lambda: struct.pack('>d', I(1)))
show("3 int subclass __float__ f e", lambda: struct.pack('>fe', I(1), I(2)))
class J(int): pass
show("3 int subclass plain", lambda: struct.pack('>d', J(3)))
class X:
    def __index__(self): return n
show("4 __index__ non-int", lambda: struct.pack('>d', X()))
class Y:
    def __float__(self): return 1
show("4 __float__ non-float", lambda: struct.pack('>d', Y()))
class Z:
    def __float__(self): raise ValueError('sentinel')
show("4 __float__ raises", lambda: struct.pack('>d', Z()))
class W:
    def __index__(self): return 7
show("4 __index__ int", lambda: struct.pack('>d', W()))
show("4 huge int", lambda: struct.pack('>d', 10**400))
show("4 str", lambda: struct.pack('>d', '1'))
show("4 None", lambda: struct.pack('>e', None))
class FS(float):
    def __float__(self): return 9.0
show("4 float subclass value", lambda: struct.pack('>d', FS(2.0)))
b = bytearray(b'!' * 9)
show("5 pad zeroed", lambda: (struct.pack_into('>xd', b, 0, n), b)[1])
b2 = bytearray(b'!' * 13)
show("5 later field fails", lambda: struct.pack_into('>dhh', b2, 1, 1.0, 1, 'x'))
show("5 later field fails: bytes", lambda: b2)
b3 = bytearray(b'!' * 9)
show("6 float offset", lambda: struct.pack_into('>d', b3, 0.5, n))
show("6 float offset: bytes", lambda: b3)
class O:
    def __index__(self): return 1
show("6 __index__ offset", lambda: (struct.pack_into('>d', b3, O(), n), b3)[1])
show("6 Struct __index__ offset", lambda: (struct.Struct('>h').pack_into(b3, O(), 5), b3)[1])
show("6 huge offset", lambda: struct.pack_into('>d', b3, 2**70, n))
show("6 unpack_from float offset", lambda: struct.unpack_from('>h', b'abcd', 0.5))
show("6 unpack_from __index__ offset", lambda: struct.unpack_from('>h', b'abcd', O()))
show("7 binary16 once", lambda: struct.pack('>2e', n, 1 + 2**-11 + 2**-40))
show("7 binary16 ties", lambda: struct.pack('<5e', 1 + 2**-11, 1 + 3 * 2**-11, 2**-25, 2**-25 + 2**-60, 3 * 2**-26))
show("7 binary16 subnormal", lambda: struct.pack('>4e', 2**-24, 2**-14 - 2**-25, 5.960464477539063e-08, -1e-30))
show("7 binary16 small", lambda: struct.pack('>3e', 2**-26, -0.0, 6.103515625e-05))
show("8 binary16 overflow", lambda: struct.pack('>2e', n, 65520.0))
show("8 binary16 max", lambda: struct.pack('>3e', 65504.0, 65519.99999999999, -65519.0))
show("8 binary16 inf", lambda: struct.pack('>2e', math.inf, -math.inf))
show("8 binary16 big", lambda: struct.pack('>e', 1e300))
show("f boundary", lambda: struct.pack('>f', 3.4028235677973366e38))
show("f below boundary", lambda: struct.pack('>f', 3.4028235677973362e38))
show("arity pack_into", lambda: struct.pack_into('>d', bytearray(8), 0, n, n))
# (Codex round 1: an arithmetic NaN's sign kept by binary16; a large offset's message exact; SystemExit and
# GeneratorExit from a float hook replaced too)
inf = float('inf')
# (an arithmetic NaN's sign is the host's: negative on x86, positive on ARM64; each half is compared with its double)
# (an arithmetic NaN's sign is the host's: negative on x86, positive on ARM64. A NaN and its negation must pack to the
# two complete quiet-NaN encodings, 7e00 and fe00, one each, in either byte order, with each half's sign the sign of
# the same value packed as a double)
def half_pair_ok(x):
    pair = {struct.pack('>e', x), struct.pack('>e', -x)}
    little = {struct.pack('<e', x), struct.pack('<e', -x)}
    signs = all((struct.pack('>e', y)[0] & 0x80) == (struct.pack('>d', y)[0] & 0x80) for y in (x, -x))
    return pair == {b'\x7e\x00', b'\xfe\x00'} and little == {b'\x00\x7e', b'\x00\xfe'} and signs
show("9 binary16 arithmetic NaN", lambda: half_pair_ok(inf - inf))
show("9 large offset message", lambda: struct.pack_into('', bytearray(), 10**18 - 100))
class HookExit:
    def __float__(self): raise SystemExit('sentinel')
class HookGenExit:
    def __float__(self): raise GeneratorExit
def hook_exits():
    out = []
    for o in (HookExit(), HookGenExit()):
        try: struct.pack('>d', o)
        except BaseException as e: out.append((type(e).__name__, str(e)))
    return out
show("9 float hook exits", hook_exits)
class CountIndex:
    calls = 0
    def __index__(self):
        CountIndex.calls += 1
        return 0
def index_once():
    b = bytearray(2)
    struct.pack_into('>h', b, CountIndex(), 7)
    try: struct.pack_into('>h', bytearray(1), CountIndex(), 7)
    except struct.error: pass
    return (CountIndex.calls, b.hex())
show("9 offset __index__ called once", index_once)
# (Codex round 2 #2: an arithmetic NaN's sign kept by every 'e' pack, after the packing code is optimized too: the
# sign was read through an array literal, whose double elements V8 stores as the canonical NaN once optimized)
def nan_sign_repeated():
    inf = float('inf')
    bad = 0
    for i in range(3000):
        x = inf - inf
        if not half_pair_ok(x): bad += 1
    return bad
show("7 arithmetic NaN sign over repeated packs", nan_sign_repeated)
# 8. a buffer is read as it lies: one with gaps is refused, a class's own __buffer__ asked, and iter_unpack reads each item
# when it is asked for
import array, codecs, os, tempfile
class Own(bytes):
    def __buffer__(self, flags): return memoryview(b"B")
def to_file(b):
    with tempfile.TemporaryFile("w+b") as f:
        try: n = os.write(f.fileno(), b)
        except BufferError as e: n = str(e)
        f.seek(0)
        return n, f.read()
def added(b):
    a = array.array("B", b"x"); a.frombytes(b)
    return a.tolist()
for name, b in (("gaps", memoryview(b"abc")[::2]), ("backwards", memoryview(b"ab")[::-1]), ("own", Own(b"A")), ("bytearray", bytearray(b"q")), ("array", array.array("B", b"r")), ("a view's part", memoryview(b"abc")[1:2])):
    for what, f in (("unpack", lambda b: struct.unpack("%dB" % len(b), b)), ("unpack_from", lambda b: struct.unpack_from("B", b)), ("Struct.unpack", lambda b: struct.Struct("%dB" % len(b)).unpack(b)),
                    ("iter_unpack", lambda b: list(struct.iter_unpack("B", b))), ("Struct.iter_unpack", lambda b: list(struct.Struct("B").iter_unpack(b))),
                    ("frombytes", added), ("array", lambda b: array.array("B", b).tolist()), ("codecs.decode", codecs.decode), ("codecs.decode latin1", lambda b: codecs.decode(b, "latin1")), ("codecs.lookup", lambda b: codecs.lookup("utf-8").decode(b)), ("os.write", to_file)):
        show("8 %s %s" % (what, name), lambda: f(b))
def live():
    b = bytearray(3); it = struct.iter_unpack("B", b); b[0] = 1; r = [next(it)]; b[2] = 5
    return r + [it.__length_hint__(), type(it).__name__, iter(it) is it] + list(it) + [next(it, None), it.__length_hint__()]
show("8 iter_unpack live", live)

# PR #25658: iter_unpack keeps a class's buffer until its end; codecs.decode asks for a plain one
class Held:
    def __buffer__(self, flags): print("get", int(flags)); return memoryview(b"AB")
    def __release_buffer__(self, view): print("release")
it = struct.iter_unpack("B", Held()); print("made"); print(next(it), next(it)); print(next(it, None)); print("end")
try: struct.iter_unpack("3B", Held())
except struct.error as e: print(e)
class Plain:
    def __buffer__(self, flags):
        if flags: raise BufferError("no")
        return memoryview(b"AB")
class Longer(bytes):
    def __buffer__(self, flags): return memoryview(b"xy")
print(codecs.decode(Plain()), codecs.lookup("utf8").decode(Plain()), codecs.lookup("utf8").decode(Longer(b"a")))
