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
