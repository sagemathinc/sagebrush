# What reads a bytes-like object takes its contents, not what a subclass's __bytes__, __iter__ or __getitem__ gives: only
# bytes(x) and what is documented to use __bytes__ do. Compared with CPython 3.14 (bytes-dunder.test.ts).
import array, base64, binascii, codecs, ctypes, gzip, hashlib, hmac, io, json, os, pickle, re, struct, tempfile, uuid, zlib
import xml.etree.ElementTree as ET


class B(bytes):
    def __bytes__(self):
        return b"other"


class BA(bytearray):
    def __bytes__(self):
        return b"other"


def show(label, f):
    try:
        r = f()
    except Exception as e:
        r = f"{type(e).__name__}: {e}"
    print(label, r)


def written(mode, x, start=b"0123456789"):
    with tempfile.TemporaryDirectory() as d:
        path = os.path.join(d, "f")
        with open(path, "wb") as f:
            f.write(start)
        with open(path, mode) as f:
            n = f.write(x)
        with open(path, "rb") as f:
            return n, f.read()


def bio(x):
    b = io.BytesIO()
    return b.write(x), b.getvalue()


def buffered(x):
    b = io.BytesIO()
    w = io.BufferedWriter(b)
    n = w.write(x)
    w.flush()
    return n, b.getvalue()


def updated(x):
    h = hashlib.sha256()
    h.update(x)
    return h.hexdigest()[:16]


for K in (B, BA):
    x, n = K(b"abcd"), K.__name__
    show(f"{n} bytes", lambda: bytes(x))
    show(f"{n} bytearray", lambda: bytearray(x))
    show(f"{n} memoryview", lambda: memoryview(x).tobytes())
    show(f"{n} BytesIO", lambda: io.BytesIO(x).getvalue())
    show(f"{n} BytesIO.write", lambda: bio(x))
    show(f"{n} BytesIO.writelines", lambda: (lambda b: (b.writelines([x, x]), b.getvalue()))(io.BytesIO()))
    show(f"{n} BufferedWriter", lambda: buffered(x))
    show(f"{n} BufferedReader", lambda: io.BufferedReader(io.BytesIO(x)).read())
    for enc in ("utf-8", "latin-1", "cp1252", "utf-16-le"):
        show(f"{n} TextIOWrapper {enc}", lambda: ascii(io.TextIOWrapper(io.BytesIO(x), encoding=enc).read()))
    for mode in ("wb", "ab", "r+b"):
        show(f"{n} open {mode}", lambda: written(mode, x))
    show(f"{n} md5", lambda: hashlib.md5(x).hexdigest()[:16])
    show(f"{n} update", lambda: updated(x))
    show(f"{n} blake2b", lambda: hashlib.blake2b(x, key=b"k").hexdigest()[:16])
    show(f"{n} hmac", lambda: hmac.new(b"key", x, "sha256").hexdigest()[:16])
    show(f"{n} b64encode", lambda: base64.b64encode(x))
    show(f"{n} b64decode", lambda: base64.b64decode(x))
    show(f"{n} urlsafe", lambda: base64.urlsafe_b64encode(x))
    show(f"{n} b16encode", lambda: base64.b16encode(x))
    show(f"{n} hexlify", lambda: binascii.hexlify(x))
    show(f"{n} crc32", lambda: (zlib.crc32(x), binascii.crc32(x), zlib.adler32(x)))
    show(f"{n} zlib", lambda: zlib.decompress(zlib.compress(x)))
    show(f"{n} gzip", lambda: gzip.decompress(gzip.compress(x)))
    show(f"{n} struct", lambda: struct.unpack("<HH", x))
    show(f"{n} from_bytes", lambda: int.from_bytes(x, "big"))
    show(f"{n} codecs latin-1", lambda: codecs.lookup("latin-1").decode(x))
    show(f"{n} decode", lambda: x.decode())
    show(f"{n} str", lambda: str(x, "ascii"))
    show(f"{n} join", lambda: b"-".join([x, x]))
    show(f"{n} %b %s", lambda: b"%b %s" % (x, x))
    show(f"{n} concat", lambda: (b"-" + x, bytes.__add__(x, b"-") if K is B else None))
    show(f"{n} compare", lambda: (x == b"abcd", b"abcd".startswith(x), x in [b"abcd"], b"xabcd".find(x)))
    show(f"{n} re", lambda: re.sub(b"b", b"-", x))
    show(f"{n} array", lambda: array.array("B", x).tolist())
    show(f"{n} frombytes", lambda: (lambda a: (a.frombytes(x), a.tolist()))(array.array("B")))
    show(f"{n} int", lambda: int(K(b"12")))
    show(f"{n} float", lambda: float(K(b"1.5")))
    show(f"{n} json", lambda: json.loads(K(b"[1, 2]")))
    show(f"{n} pickle", lambda: pickle.loads(K(pickle.dumps([1, 2]))))
    show(f"{n} uuid", lambda: uuid.UUID(bytes=K(b"0123456789abcdef")))
    show(f"{n} xml", lambda: ET.fromstring(K(b"<a>t</a>")).text)
    show(f"{n} c_char", lambda: ctypes.c_char(K(b"a")).value)
    show(f"{n} exec", lambda: eval(compile(K(b"1 + 1"), "x", "eval")))
