# base64 and binascii as CPython 3.14.10 (#22455): the padding rules, validate/strict_mode, the alphabets and the argument
# types.  The .out is CPython's (python3 -I); test/base64.test.ts compares.
import array
import base64
import binascii
import random
import zlib


def r(f, *a, **k):
    try:
        return repr(f(*a, **k))
    except Exception as e:
        return "%s: %s" % (type(e).__name__, e)


for s in ["", "=", "==", "Y", "YQ", "YQ=", "YQ==", "YQ===", "YQ====", "YWI", "YWI=", "YWI==", "YWJj", "YWJj=", "YWJjZ", "YQ==YQ==",
          "YW=I", "YW=I=", "Y=Q=", "Y=", "=YQ==", "YWJj=YWJj", "YW Jj", "YWJj\n", "\nYWJj", "YQ==\n", "YQ=\n=", "a-_b", "a+/b", "Y!Q=="]:
    print(repr(s), "|", r(base64.b64decode, s), "|", r(base64.b64decode, s, validate=True), "|", r(base64.urlsafe_b64decode, s),
          "|", r(base64.b64decode, s.encode(), b"-_"), "|", r(base64.b64decode, s, "-_", True))

# every kind of argument, for every function
KINDS = [b"YWJj", "YWJj", "YWJ\u00e9", bytearray(b"YWJj"), memoryview(b"YWJj"), memoryview(b"YxWxJxjx")[::2], array.array("B", b"YWJj"),
         array.array("H", [22873, 27210]), 5, 0, None, 1.5, [89, 87], (89,), {}, b"", "", bytes]
for f in [binascii.a2b_base64, binascii.b2a_base64, binascii.hexlify, binascii.b2a_hex, binascii.unhexlify, binascii.a2b_hex, binascii.crc32,
          zlib.crc32, zlib.adler32, base64.b64encode, base64.b64decode,
          base64.standard_b64encode, base64.standard_b64decode, base64.urlsafe_b64encode, base64.urlsafe_b64decode,
          base64.b16encode, base64.b16decode, base64.encodebytes, base64.decodebytes]:
    for v in KINDS:
        name = v.hex() if isinstance(v, memoryview) else repr(v)
        print(f.__name__, type(v).__name__, name, r(f, v))

# altchars, casefold, long input
D = b"\xfb\xef\xff" * 3
print(base64.b64encode(D), base64.urlsafe_b64encode(D), base64.b64encode(D, b"*."), base64.b64encode(D, altchars=bytearray(b"-+")))
for alt in [b"-", b"-_.", "-_", b"", 5]:
    print(alt, r(base64.b64encode, D, alt), r(base64.b64decode, "a-_b", alt))
print(r(base64.b64decode, "a/+b", b"/+"), r(base64.b64decode, "a-_b", b"+-", True))
for s in ["6a", "6A", "6", "6A6", " 6A", "6A\n", "GG", ""]:
    print(repr(s), r(base64.b16decode, s), r(base64.b16decode, s, True), r(base64.b16decode, s.encode(), casefold=True))
long = bytes(range(256)) * 3
e = base64.encodebytes(long)
print(e.count(b"\n"), max(map(len, e.split(b"\n"))), base64.decodebytes(e) == long, r(base64.b64decode, e, validate=True))
print(base64.b64decode(base64.b64encode(long), validate=True) == long)


# strict_mode: keyword only, by its truth, after the data's type
class T:
    def __init__(self, v):
        self.v = v

    def __bool__(self):
        print("asked")
        return self.v


for v in [T(True), T(False), [], [1], 0, 2, None]:
    print(r(binascii.a2b_base64, "YW Jj", strict_mode=v))
print(r(binascii.a2b_base64, 5, strict_mode=T(True)))
print(r(binascii.a2b_base64, "YWJj", True)[:9], "|", r(binascii.a2b_base64)[:9], "|", r(binascii.a2b_base64, "YWJj", strict=True))
print(issubclass(binascii.Error, ValueError))

# random texts: the bytes or the message, both modes
R = random.Random(22455)
h = 0
for n in range(4000):
    s = bytes(R.choice(b"YQ=+/9") if R.random() < .9 else R.choice(b"=\n -_\xff") for _ in range(R.randint(0, 11)))
    a, b = r(binascii.a2b_base64, s), r(binascii.a2b_base64, s, strict_mode=True)
    h = zlib.crc32((a + b).encode(), h)
    if n % 100 == 0:
        print(s, a, b, h)


# a buffer is asked for once and given back, also when the call fails; the data is what it is after the flag's truth
class Exporter:
    def __init__(self, data):
        self.data, self.busy, self.log = data, False, []

    def __buffer__(self, flags):
        if self.busy:
            raise BufferError("busy")
        self.busy = True
        self.log.append("get")
        return memoryview(self.data)

    def __release_buffer__(self, view):
        self.busy = False
        self.log.append("release")


class Fails:
    def __bool__(self):
        raise KeyError("truth")


class Writes:
    def __init__(self, b):
        self.b = b

    def __bool__(self):
        self.b[0:1] = b"Z"
        try:
            self.b.append(1)
        except BufferError as e:
            print("BufferError", e)
        return False


for f in [binascii.a2b_base64, binascii.b2a_base64, binascii.hexlify, binascii.b2a_hex, binascii.unhexlify, binascii.a2b_hex, binascii.crc32,
          zlib.crc32, zlib.adler32, zlib.compress, zlib.decompress, base64.b64encode, base64.b64decode, base64.standard_b64decode,
          base64.urlsafe_b64encode, base64.urlsafe_b64decode, base64.b16encode, base64.b16decode]:
    for data in [b"YQ==", b"4142", b"Y", b"", bytearray(b"YWJj"), memoryview(b"YxQx=x=x")[::2]]:
        x = Exporter(data)
        got = r(f, x)
        print(f.__name__, bytes(data), got if f is not zlib.compress or "Error" in got else zlib.decompress(zlib.compress(data)), x.log, x.busy)
for f in [base64.encodebytes, base64.decodebytes]:
    x = Exporter(b"YQ==")
    print(f.__name__, r(f, x), x.log, x.busy)
for f, kw in [(binascii.a2b_base64, "strict_mode"), (binascii.b2a_base64, "newline")]:
    x = Exporter(b"YQ==")
    print(r(f, x, **{kw: Fails()}), x.log)
    b = bytearray(b"YWJj")
    print(r(f, b, **{kw: Writes(b)}), b)
    b.append(1)
m = memoryview(b"YQ==")
m.release()
for f in [binascii.a2b_base64, binascii.b2a_base64, binascii.unhexlify, binascii.hexlify]:
    print(f.__name__, r(f, m), r(f, None))


class S(str):
    pass


for f in [binascii.a2b_base64, binascii.unhexlify, binascii.hexlify, base64.b64decode, base64.b16decode, base64.b64encode, base64.urlsafe_b64decode]:
    print(f.__name__, r(f, S("4142")), r(f, S("4\xe9")))


# the buffer held is the bytearray's own, whoever hands it out: not re-sized meanwhile, and free after
class Own(bytearray):
    def __buffer__(self, flags):
        return super().__buffer__(flags)


for f, kw in [(binascii.a2b_base64, "strict_mode"), (binascii.b2a_base64, "newline")]:
    for make in [Own, bytearray, lambda b: b]:
        b = bytearray(b"YWJj") if make is not Own else Own(b"YWJj")
        x = Exporter(b) if make is bytearray else b if make is Own else memoryview(b)
        print(r(f, x, **{kw: Writes(b)}), bytes(b))
        if isinstance(x, memoryview):
            x.release()
        b.append(1)
        print(len(b))
