# codecs.encode and codecs.decode (lib/_codecs.py) as CPython's: the codec is called, not the argument's own
# encode()/decode() override, and an argument of the wrong type is refused with the codec function's message;
# a pickle of bytes (which names _codecs.encode) round-trips. Compared with CPython 3.14 (unicode-errors.test.ts).
import codecs
class Sub(str):
    def encode(self, *a, **k): return b'custom'
class BSub(bytes):
    def decode(self, *a, **k): return 'custom'
cases = [
 ("encode Sub utf-16", lambda: codecs.encode(Sub('a'), 'utf-16')),
 ("encode Sub utf-8", lambda: codecs.encode(Sub('a'), 'utf-8')),
 ("encode Sub default", lambda: codecs.encode(Sub('a'))),
 ("encode int utf-16", lambda: codecs.encode(1, 'utf-16')),
 ("encode int utf-8", lambda: codecs.encode(1, 'utf-8')),
 ("encode int latin-1", lambda: codecs.encode(1, 'latin-1')),
 ("encode bytes utf-8", lambda: codecs.encode(b'a', 'utf-8')),
 ("encode str bad enc", lambda: codecs.encode('a', 'nope')),
 ("decode BSub utf-16", lambda: codecs.decode(BSub(b'\xff\xfea\x00'), 'utf-16')),
 ("decode int utf-16", lambda: codecs.decode(0, 'utf-16')),
 ("decode int utf-8", lambda: codecs.decode(0, 'utf-8')),
 ("decode str utf-8", lambda: codecs.decode('a', 'utf-8')),
 ("decode bytearray", lambda: codecs.decode(bytearray(b'a'), 'utf-8')),
 ("decode memoryview", lambda: codecs.decode(memoryview(b'a'), 'latin-1')),
 ("decode int ascii", lambda: codecs.decode(0, 'ascii')),
 ("encode errors int", lambda: codecs.encode('a', 'utf-8', 1)),
 ("encode enc int", lambda: codecs.encode('a', 1)),
 ("decode enc int", lambda: codecs.decode(b'a', 1)),
 ("_codecs.encode Sub", lambda: __import__('_codecs').encode(Sub('a'), 'utf-16')),
]
for name, f in cases:
    try: print(name, '->', ascii(f()))
    except Exception as e: print(name, '->', type(e).__name__, str(e))
import pickle, array
for enc in ['utf-8','utf-8-sig','utf-16','utf-16-le','utf-16-be','utf-32','utf-32-le','utf-32-be','ascii','latin-1','cp1252','raw-unicode-escape','UTF_8','Latin1','u8']:
    out=[]
    for f,arg in [(codecs.encode,1),(codecs.decode,1),(codecs.decode,'a'),(codecs.encode,'h\xe9'),(codecs.decode,b'h\xe9')]:
        try: out.append(ascii(f(arg, enc)))
        except Exception as e: out.append(f'{type(e).__name__}: {e}')
    print(enc, '|', ' || '.join(out))
for proto in range(6):
    print(proto, pickle.loads(pickle.dumps(b'\x00\xff abc', proto)), pickle.loads(pickle.dumps(bytearray(b'\xfe'), proto)))
print(ascii(codecs.decode(array.array('B', [104, 105]), 'ascii')))
print(ascii(codecs.decode(bytearray(b'\xff\xfeh\x00'), 'utf-16')))
print(ascii(codecs.encode('\ud800', 'utf-8', 'surrogatepass')))
try: codecs.encode('\ud800', 'utf-8')
except UnicodeEncodeError as e: print(e)
print(ascii(codecs.decode(b'\xff', 'utf-8', 'replace')))

# the clinic's argument order: encoding's type, errors's, then the codec, then the object
import array


class Meta(type):
    def __getattribute__(cls, name):
        if name == "__getitem__":
            raise ValueError("queried the class for __getitem__")
        return super().__getattribute__(name)


class MB(bytes, metaclass=Meta):
    pass


class Proxy:
    @property
    def __class__(self):
        return str


for label, f in (
        ("decode(1, utf-8, 7)", lambda: codecs.decode(1, "utf-8", 7)),
        ("encode(1, utf-8, 7)", lambda: codecs.encode(1, "utf-8", 7)),
        ("encode(x, missing, 7)", lambda: codecs.encode("x", "missing", 7)),
        ("decode(b, missing, 7)", lambda: codecs.decode(b"x", "missing", 7)),
        ("encode(x, 7, 7)", lambda: codecs.encode("x", 7, 7)),
        ("encode(x, utf-8, None)", lambda: codecs.encode("x", "utf-8", None)),
        ("utf-8-sig metaclass", lambda: codecs.decode(MB(b"abc"), "utf-8-sig")),
        ("utf-8-sig array", lambda: codecs.decode(array.array("B", [239, 187, 191, 97]), "utf-8-sig")),
        ("utf-8-sig signed view", lambda: codecs.decode(memoryview(b"\xef\xbb\xbfa").cast("b"), "utf-8-sig")),
        ("utf-8-sig bytearray", lambda: codecs.decode(bytearray(b"\xef\xbb\xbfa"), "utf-8-sig")),
        ("utf-8-sig view", lambda: codecs.decode(memoryview(b"\xef\xbb\xbfa"), "utf-8-sig")),
        ("utf-8-sig int", lambda: codecs.decode(5, "utf-8-sig")),
        ("encode Proxy", lambda: codecs.encode(Proxy(), "utf-8")),
        ("decode Proxy raw-unicode-escape", lambda: codecs.decode(Proxy(), "raw-unicode-escape")),
):
    try:
        r = f()
    except Exception as e:
        r = f"{type(e).__name__}: {e}"
    print(label, ascii(r))
