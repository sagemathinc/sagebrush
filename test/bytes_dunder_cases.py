# bytes() consults __bytes__ first (before the str refusal, the int count and the buffer), bytearray() never does;
# a non-convertible argument is "cannot convert". Compared with CPython 3.14 (unicode-errors.test.ts).
class B(bytes):
    def __bytes__(self): return b'b'
class BA(bytearray):
    def __bytes__(self): return b'x'
class I(int):
    def __bytes__(self): return b'i'
class Bad(bytes):
    def __bytes__(self): return bytearray(b'q')
class Sub(bytes): pass
class RetSub(bytes):
    def __bytes__(self): return Sub(b'sub')
class MV:
    def __bytes__(self): return b'mv'
class Plain(bytes): pass
cases = [
 ("bytes(B)", lambda: bytes(B(b'a'))),
 ("bytearray(B)", lambda: bytearray(B(b'a'))),
 ("bytes(BA)", lambda: bytes(BA(b'a'))),
 ("bytes(I(3))", lambda: bytes(I(3))),
 ("bytearray(I(3))", lambda: bytearray(I(3))),
 ("bytes(Bad)", lambda: bytes(Bad(b'a'))),
 ("bytes(RetSub)", lambda: bytes(RetSub(b'a'))),
 ("type(bytes(RetSub))", lambda: type(bytes(RetSub(b'a'))).__name__),
 ("bytes(MV())", lambda: bytes(MV())),
 ("bytes(Plain)", lambda: bytes(Plain(b'p'))),
 ("Sub(B)", lambda: Sub(B(b'a'))),
 ("type(Sub(B))", lambda: type(Sub(B(b'a'))).__name__),
 ("bytes(B, 'ascii')", lambda: bytes(B(b'a'), 'ascii')),
 ("bytes(memoryview(B))", lambda: bytes(memoryview(B(b'a')))),
 ("b''.join([B])", lambda: b''.join([B(b'a')])),
 ("B + b''", lambda: B(b'a') + b''),
 ("int.from_bytes(B)", lambda: int.from_bytes(B(b'a'), 'big')),
]
for name, f in cases:
    try: print(name, '->', ascii(f()))
    except Exception as e: print(name, '->', type(e).__name__, str(e))
class StrB(str):
    def __bytes__(self): return b'sb'
class Raises:
    def __bytes__(self): raise ValueError('boom')
class NoneB:
    __bytes__ = None
more = [
 ("bytearray(MV())", lambda: bytearray(MV())),
 ("bytes(StrB)", lambda: bytes(StrB('a'))),
 ("bytes(StrB, 'ascii')", lambda: bytes(StrB('a'), 'ascii')),
 ("bytes(Raises())", lambda: bytes(Raises())),
 ("bytes(NoneB())", lambda: bytes(NoneB())),
 ("bytes(B) is result", lambda: (lambda o: bytes(o) is o)(B(b'a'))),
 ("bytes([1,2])", lambda: bytes([1, 2])),
 ("bytes(3)", lambda: bytes(3)),
 ("bytes()", lambda: bytes()),
 ("bytearray(BA)", lambda: bytearray(BA(b'a'))),
]
for name, f in more:
    try: print(name, '->', ascii(f()))
    except Exception as e: print(name, '->', type(e).__name__, str(e))
for f in (bytes, bytearray):
    for x in (object(), 1.5, None):
        try: f(x)
        except TypeError as e: print(f.__name__, type(x).__name__, e)
