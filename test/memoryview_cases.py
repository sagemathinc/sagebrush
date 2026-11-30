# CPython 3.14.10 on 64-bit little-endian Linux.
from array import array
import sys


def result(f, *args):
    try:
        return f(*args)
    except Exception as e:
        return type(e).__name__


def delete_slice(a, key):
    del a[key]


def set_slice(a, key, value):
    a[key] = value


def iadd(a, b):
    a += b


def imul(a, n):
    a *= n


def exports():
    # #7: each child holds an export independently of its parent.
    a = bytearray(b'abc')
    m = memoryview(a)
    s = m[::2]
    r = m.toreadonly()
    c = m.cast('b')
    v = memoryview(m)
    print('7 bytearray', result(a.pop), result(a.append, 100), a, m.tobytes())
    a[:] = b'xyz'
    m.release()
    m.release()
    print('7 slice', s.tobytes(), result(delete_slice, a, slice(0, 1)))
    s.release()
    print('7 readonly', r.tobytes(), result(a.pop))
    r.release()
    print('7 cast', c.tolist(), result(a.pop))
    c.release()
    print('7 view of view', result(a.pop))
    v.release()
    print('7 released', a.pop(), a)
    with memoryview(a):
        print('7 context', result(a.pop), result(a.extend, b''))
    print('7 exit', a.pop())

    a = array('i', [1, 2, 3])
    parent = memoryview(a)
    m = parent[::-1]
    parent.release()
    print('7 array shrink', result(a.pop), result(a.remove, 1),
          result(delete_slice, a, slice(1, None, 2)),
          result(set_slice, a, slice(1, None), array('i', [9])), a.tolist())
    print('7 array grow', result(a.append, 4), result(a.insert, 0, 4),
          result(a.extend, [4]), result(a.fromlist, [4]),
          result(a.frombytes, b'\x00' * 4),
          result(iadd, a, array('i', [4])), result(imul, a, 2), a.tolist())
    print('7 array no change', result(delete_slice, a, slice(1, 1)),
          result(a.extend, []), result(a.fromlist, []), result(a.frombytes, b''),
          result(iadd, a, array('i')), result(imul, a, 1))
    a[:] = array('i', [4, 5, 6])
    a.reverse()
    print('7 array writes', m.tolist())
    m.release()
    print('7 array released', a.pop(), a.tolist())

    a = bytearray(b'abc')
    m = memoryview(a)


    class ReleaseParent:
        def __index__(self):
            m.release()
            print('7 during slice', result(a.pop))
            return 2


    s = m[::ReleaseParent()]
    print('7 slice after release', s.tobytes())
    s.release()
    print('7 slice freed', a.pop())
    m = memoryview(a)
    print('7 failed slice', result(lambda: m[::0]))
    m.release()
    print('7 failed slice freed', a.pop())
    a = array('i', [1, 2])
    with memoryview(a):
        print('7 repeat count first', result(imul, a, 1 << 63),
              result(imul, a, 1 << 62), result(imul, a, -(1 << 63)), a.tolist())
    a = array('i')
    with memoryview(a):
        print('7 empty repeat count', result(imul, a, 1 << 63), result(imul, a, 2))



    class Count:
        def __init__(self, value):
            self.value = value

        def __index__(self):
            return self.value


    a = array('i', [1, 2])
    b = a
    with memoryview(a):
        print('7 index repeat count', result(imul, a, Count(1)), a is b,
              result(imul, a, Count(2)), result(imul, a, Count(1 << 63)),
              result(imul, a, Count(0)), a.tolist())
    a *= Count(2)
    print('7 index repeat released', a is b, a.tolist(), (a * Count(0)).tolist(),
          (Count(1) * a).tolist())
    a = array('i', [1, 2])
    with memoryview(a):
        print('7 insert checks first', result(a.insert, '1', 3),
              result(a.insert, 1 << 63, 3), result(a.insert, 0, 'x'),
              result(a.insert, Count(0), 3), a.tolist())
        print('7 frombytes checks first', result(a.frombytes, a),
              result(a.frombytes, array('h', [1, 2])),
              result(a.frombytes, b'abc'), result(a.frombytes, b'abcd'), a.tolist())
    a.insert(Count(-1), 3)
    print('7 insert released', a.tolist(), result(a.frombytes, a),
          result(a.insert, 1.0, 3), a.tolist())


    class Reflected(Count):
        def __rmul__(self, other):
            return 'reflected'


    class Declined(Count):
        def __rmul__(self, other):
            return NotImplemented


    def imul_result(a, n):
        a *= n
        return a


    a = array('i', [1, 2])
    with memoryview(a):
        print('7 reflected repeat', result(lambda: a * Reflected(2)),
              result(imul_result, a, Reflected(2)), a.tolist())
        print('7 declined reflection', result(lambda: (a * Declined(2)).tolist()),
              result(imul, a, Declined(2)), a.tolist())


    class IndexedArray(array):
        def __index__(self):
            return 2


    print('7 array as count', result(lambda: IndexedArray('i', [3]) * array('i', [1, 2])),
          (array('i', [1, 2]) * IndexedArray('i', [3])).tolist())
    huge = Count((1 << 63) - 1)
    a = array('i')
    print('7 huge count of empty', array('i') * huge, huge * array('i'),
          imul_result(a, huge), result(lambda: array('i', [1]) * huge))
    a = array('i', [1, 2])
    print('7 direct repeat', result(a.__mul__, None), result(a.__rmul__, None),
          result(a.__imul__, None), a.__mul__(Count(2)).tolist())


def iteration():
    # #8: iteration sees writes, also through a reversed typed view.
    a = bytearray(b'abc')
    m = memoryview(a)
    it = iter(m)
    print('8 iterator type', type(it).__name__, iter(it) is it)
    a[0] = 120
    first = next(it)
    a[1] = 121
    print('8 live', first, next(it), next(it), result(next, it))
    m.release()
    print('8 exhausted', result(next, it))
    a = array('h', [1, 2, 3, 4])
    m = memoryview(a)[::-2]
    it = iter(m)
    a[-1] = -7
    print('8 typed', next(it))
    m.release()
    print('8 released', result(next, it), result(next, it), result(iter, m))
    a = bytearray(b'a')
    m = memoryview(a)
    it = iter(m)
    print('8 retained', result(a.pop), next(it), result(next, it))
    m.release()
    print('8 released exporter', a.pop())
    a = bytearray(b'\x00\x38\x00\x3c')
    m = memoryview(a).cast('e')
    it = iter(m)
    a[:2] = b'\x00\x40'
    print('8 half', next(it), next(it), m.tolist())


def copies():
    # #9: preserve raw element bytes, even for noncanonical scalar encodings.
    src = memoryview(bytes.fromhex('0100807f2301c07f')).cast('f')
    buf = bytearray(8)
    dst = memoryview(buf).cast('f')
    dst[:] = src
    print('9 float32', buf.hex())
    dst[::-1] = dst
    print('9 reverse overlap', buf.hex())
    src = array('d', bytes.fromhex('010000000000f07f020000000000f8ff'))
    buf = bytearray(32)
    dst = memoryview(buf).cast('d')[::2]
    dst[:] = src
    print('9 float64 strided', buf.hex())
    a = bytearray(b'abcde')
    m = memoryview(a)
    m[1:] = m[:-1]
    print('9 contiguous overlap', a)
    m[::2] = m[::-2]
    print('9 strided overlap', a)
    print('9 structures', result(set_slice, m, slice(None), b'x'),
          result(set_slice, m, slice(None), m.cast('b')),
          result(set_slice, m, slice(None), [1, 2, 3, 4, 5]), a)
    a = bytearray(3)
    memoryview(a).cast('?')[:] = memoryview(b'\x02\x00\xff').cast('?')
    print('9 bool bytes', a.hex())


def comparison():
    # #10: compare live elements even when both operands are the same view.
    a = array('d', [float('nan')])
    m = memoryview(a)
    other = memoryview(a)
    print('10 nan', m == m, m != m, m == other, m == a)
    a[0] = -0.0
    print('10 ordinary', m == m, m != m, m == other, m == array('i', [0]))
    other.release()
    print('10 released operands', m == other, other == m, m != other)
    m.release()
    print('10 released identity', m == m, m != m, m == other)
    m = memoryview(b'\x00\x7e\x00\x3c').cast('e')
    print('10 half nan', m == m, m != m, m[1:] == m[1:], m[1:] == array('d', [1.0]))


def hashing():
    # #11: error order, permitted formats, exporter hashability and cached hash.
    a = memoryview(bytearray(b'a'))
    m = a.toreadonly()
    print('11 mutable bytes', result(hash, a), result(hash, m))
    print('11 mutable array', result(hash, memoryview(array('B', [97])).toreadonly()))
    m = memoryview(b'axb')[::-2]
    h = hash(m)
    print('11 readonly', h == hash(b'ba'), h == hash(m))
    m.release()
    print('11 cached', hash(m) == h)
    m = memoryview(b'a')
    m.release()
    print('11 uncached', result(hash, m))
    print('11 formats', hash(memoryview(b'a').cast('b')) == hash(b'a'),
          hash(memoryview(b'a').cast('c')) == hash(b'a'),
          result(hash, memoryview(b'ab').cast('h')))


    class UnhashableBytes(bytes):
        __hash__ = None


    print('11 unhashable subclass', result(hash, memoryview(UnhashableBytes(b'a'))))


    class HashableBytearray(bytearray):
        def __hash__(self):
            print('11 during exporter hash', result(m.release))
            return 42


    a = HashableBytearray(b'a')
    parent = memoryview(a)
    m = parent.toreadonly()
    parent.release()
    h = hash(m)
    a[0] = 98
    print('11 cached after exporter write', h == hash(b'a'), hash(m) == h)
    m.release()
    print('11 released after hash', a.pop())


def strides():
    # #12: clamp slice steps, then compose strides in a signed 64-bit lane.
    m = memoryview(b'abc')
    huge = 1 << 100
    print('12 positive', m[::huge].strides, m[::huge].tolist())
    print('12 negative', m[::-huge].strides, m[::-huge].tolist())
    print('12 composed', m[::huge][::2].strides, m[::-huge][::2].strides,
          m[::huge][::-1].strides, m[::2][::huge].strides)
    m = memoryview(b'abcdefgh').cast('i')
    print('12 typed', m[::huge].strides, m[::huge].tobytes(),
          m[::-huge].strides, m[::-huge].tobytes())
    print('12 empty', m[:0:huge].strides, m[:0:huge].tobytes())
    print('12 safe boundary', m[::(1 << 53) + 1].strides)


    class Step:
        def __index__(self):
            print('12 index called')
            return huge


    print('12 index result', m[::Step()].strides, result(lambda: m[::0]))


cases = {'7': exports, '8': iteration, '9': copies, '10': comparison, '11': hashing, '12': strides}
if len(sys.argv) == 1:
    for case in cases.values():
        case()
else:
    cases[sys.argv[1]]()
