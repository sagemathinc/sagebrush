# bytes() consults __bytes__ first (before the str refusal, the int count and the buffer), bytearray() never does;
# a non-convertible argument is "cannot convert". Compared with CPython 3.14 (bytes-dunder.test.ts).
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

# a subclass's constructor copies what __bytes__ returned; bytes.__bytes__; a metaclass's __bytes__; bytearray's count,
# buffer and iteration order; bytearray.extend never a count; "cannot convert" for any TypeError from iter()
x = b'abc'


class Wrapper:
    def __init__(self, v):
        self.v = v

    def __bytes__(self):
        return self.v


class Sup(bytes):
    def __bytes__(self):
        return super().__bytes__()


class M(type):
    def __bytes__(cls):
        return b'm'


class WithMeta(metaclass=M):
    pass


class BufAndBytes:
    def __bytes__(self):
        return b'a'

    def __buffer__(self, flags):
        return memoryview(b'a')


class BufBytesIter(BufAndBytes):
    def __iter__(self):
        yield 66


class BadIndexIter:
    def __index__(self):
        raise TypeError

    def __iter__(self):
        yield 65

    def __bytes__(self):
        return b'A'


class IndexIter:
    def __index__(self):
        return 2

    def __iter__(self):
        yield 65

    def __bytes__(self):
        return b'A'


class NoneIter:
    __iter__ = None


class IterRaises:
    def __iter__(self):
        raise TypeError('iter raised this')


class IndexNone:
    def __index__(self):
        return None


class OnlyBuffer:
    def __buffer__(self, flags):
        return memoryview(b'buffer')


def ext(v):
    b = bytearray(b'*')
    b.extend(v)
    return b


def sub_wrapper():
    y = Sub(Wrapper(x))
    return type(x).__name__, type(y).__name__, x is y, y


def shared_sub():
    s = Sub(b'q')
    s.attr = 1
    y = Plain(Wrapper(s))
    return type(s).__name__, type(y).__name__, y is s, hasattr(y, 'attr'), y


cases2 = [
    ("Sub(Wrapper(x))", sub_wrapper),
    ("Plain(Wrapper(Sub))", shared_sub),
    ("bytes(x) is x", lambda: bytes(x) is x),
    ("x.__bytes__() is x", lambda: x.__bytes__() is x),
    ("Sub(b'q').__bytes__()", lambda: (type(Sub(b'q').__bytes__()).__name__, Sub(b'q').__bytes__())),
    ("bytes(Sup(b'a'))", lambda: bytes(Sup(b'a'))),
    ("Sup(Sup(b'a'))", lambda: Sup(Sup(b'a'))),
    ("bytes(WithMeta)", lambda: bytes(WithMeta)),
    ("bytes(WithMeta())", lambda: bytes(WithMeta())),
    ("bytearray(BufAndBytes())", lambda: bytearray(BufAndBytes())),
    ("extend BufBytesIter", lambda: ext(BufBytesIter())),
    ("bytearray(BadIndexIter())", lambda: bytearray(BadIndexIter())),
    ("bytes(BadIndexIter())", lambda: bytes(BadIndexIter())),
    ("extend IndexIter", lambda: ext(IndexIter())),
    ("bytes(NoneIter())", lambda: bytes(NoneIter())),
    ("bytearray(NoneIter())", lambda: bytearray(NoneIter())),
    ("bytes(IterRaises())", lambda: bytes(IterRaises())),
    ("bytearray(IterRaises())", lambda: bytearray(IterRaises())),
    ("bytearray(IndexNone())", lambda: bytearray(IndexNone())),
    ("bytes(OnlyBuffer())", lambda: bytes(OnlyBuffer())),
    ("bytearray(OnlyBuffer())", lambda: bytearray(OnlyBuffer())),
    ("extend 1.5", lambda: ext(1.5)),
    ("extend 5", lambda: ext(5)),
    ("extend NoneIter", lambda: ext(NoneIter())),
]
for label, f in cases2:
    try:
        r = f()
    except Exception as e:
        r = f"{type(e).__name__}: {e}"
    print(label, r)
