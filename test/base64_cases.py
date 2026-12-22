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
