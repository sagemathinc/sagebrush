"""Regenerate the adjacent .out with CPython 3.14.10, NumPy 2.5.1, SciPy 1.18.1."""
import sys
sys.tracebacklimit = 0
import numpy as np
from scipy.integrate import trapezoid


def row(label, f):
    try:
        print(label, repr(f()))
    except Exception as e:
        print(label, type(e).__name__, repr(str(e)))


def info(a):
    return (a.shape, a.strides, a.dtype.str, a.dtype.byteorder, a.flags.num,
            type(a.base).__name__, a.tolist(), a.tobytes().hex())


# ndarray's two Examples. Only inspect uninitialized storage after filling it.
def allocated():
    a = np.ndarray(shape=(2, 2), dtype=np.float64, order='F')
    a[:] = [[1, 2], [3, 4]]
    return info(a), a.tobytes(order='F').hex()


row('allocated', allocated)
row('skip', lambda: info(np.ndarray((2,), buffer=np.array([1, 2, 3]),
                                    offset=np.int_().itemsize, dtype=np.int_)))


def sharing(source):
    b = bytearray(range(12))
    buf = source(b)
    a = np.ndarray((2, 2), dtype='>i2', buffer=buf, offset=1, strides=(6, 2))
    before = info(a)
    a[1, 0] = -2
    buf[1] = 7
    return before, a.tolist(), buf[7:9].tolist() if isinstance(buf, np.ndarray) else list(buf[7:9])


for source in (bytearray, lambda b: memoryview(b)[1:], lambda b: np.arange(12, dtype='u1')):
    row('sharing', lambda: sharing(source))


def buffer_write():
    b = bytearray(range(10))
    a = np.frombuffer(b, np.dtype('>i2'), count=3, offset=1)
    b[1] = 1
    a[1:] = a[:2]
    b[2] = 9
    return info(a), b.hex()


row('frombuffer write', buffer_write)
row('reinterpret', lambda: info(np.ndarray((3,), '>i2', np.array([65536, 131072, 196608], '<i4'), 2, (4,))))
row('Fortran', lambda: info(np.ndarray((2, 3), '|u1', bytes(range(6)), order='F')))
row('negative', lambda: info(np.ndarray(3, '>i2', bytes(range(8)), 6, (-3,))))
row('stride zero', lambda: info(np.ndarray((2, 3), '>i2', b'\xff\xfe', strides=(0, 0))))
row('scalar', lambda: info(np.ndarray((), '>f8', bytes.fromhex('3ff8000000000000'))))
row('empty', lambda: info(np.ndarray((2, 0), 'i2', b'')))
row('inferred', lambda: info(np.ndarray(-1, '>i2', b'012345', 1)))
row('view', lambda: info(np.ndarray(2, 'i2', memoryview(b'01234')[1:])))
row('bool bytes', lambda: info(np.frombuffer(b'\x02\x00\x04', '?').copy()))
row('bool cast', lambda: np.frombuffer(b'\x02\x00\x04', '?').astype('>i2').tolist())


def readonly(b):
    a = np.ndarray(2, '>i2', b)
    a[0] = 9


for b in (bytes(4), memoryview(bytearray(4)).toreadonly(), np.frombuffer(bytes(4), 'u1')):
    row('readonly', lambda: readonly(b))
for bad in (lambda: np.ndarray((3, 4), buffer=b'123'), lambda: np.ndarray(-2),
            lambda: np.ndarray((2, 3), strides=(4,)), lambda: np.ndarray(2, 'i2', b'0123', 0, (-2,)),
            lambda: np.ndarray(2, buffer=np.arange(6)[::2]), lambda: np.ndarray(1, buffer=memoryview(b'123')[::2]),
            lambda: np.ndarray(2, order='W'), lambda: np.ndarray(1, buffer=[]),
            lambda: np.frombuffer(b'123', '>i2'), lambda: np.frombuffer(b'123', '>i2', count=2),
            lambda: np.frombuffer(b'123', offset=-1), lambda: np.frombuffer(memoryview(b'123')[::2])):
    row('error', bad)


# The numeric frombuffer Examples and byte order on both paths.
row('uint8', lambda: info(np.frombuffer(b'\x01\x02', dtype=np.uint8)))
row('count', lambda: info(np.frombuffer(b'\x01\x02\x03\x04\x05', dtype=np.uint8, count=3)))
for code in ('>i2', '<u4', '>f8', '=i4', '|u1', '>c8', '>i8'):
    row(code, lambda: info(np.frombuffer(np.array([1, 2], code).tobytes(), np.dtype(code))))
    row('orders', lambda: [(repr(d), str(d), d.str, d.byteorder, d.isnative, d.name)
                           for d in (np.dtype(code), np.dtype(code).newbyteorder(),
                                     np.dtype(code).newbyteorder('N'), np.dtype(code).newbyteorder('little'))])
row('special', lambda: info(np.frombuffer(bytes.fromhex('7ff80000000000007ff0000000000000fff0000000000000'), '>f8')))
row('complex', lambda: info(np.array([1+2j, 3-4j], '>c16')[::-1]))
row('invalid order', lambda: np.dtype('i4').newbyteorder('x'))
row('order type', lambda: np.dtype('i4').newbyteorder(None))


def orders():
    native, swapped = np.dtype('<i2'), np.dtype('>i2')
    return (native.newbyteorder('S') == swapped, native.newbyteorder() == swapped,
            native == swapped.newbyteorder('S'), native == swapped.newbyteorder('='),
            native == swapped.newbyteorder('N'), native == native.newbyteorder('|'),
            native == native.newbyteorder('<'), native == native.newbyteorder('L'),
            swapped == native.newbyteorder('>'), swapped == native.newbyteorder('B'))


row('newbyteorder examples', orders)


class Interface:
    def __init__(self, data, **kw):
        self.__array_interface__ = dict(shape=(2, 2), typestr='>i2', data=data, version=3, strides=(6, 2))
        self.__array_interface__.update(kw)

    def __array__(self, dtype=None, copy=None):
        raise AssertionError('interface must win')


class Method:
    def __init__(self):
        self.a = np.array([1, 2], dtype='>i2')
        self.calls = []

    def __array__(self, dtype=None, copy=None):
        self.calls.append((dtype, copy))
        return self.a


def protocol(fn, cp, dt):
    b = bytearray(range(12))
    a = fn(Interface(b, offset=1), dtype=dt, copy=cp)
    b[1] = 1
    a[1, 0] = 3
    return info(a), b.hex()


def method(fn, cp, dt):
    m = Method()
    a = fn(m, dtype=dt, copy=cp)
    return info(a), a is m.a, m.calls


for fn in (np.array, np.asarray):
    row(fn.__name__, lambda: info(fn(Interface(bytes(range(12))))))
    row('interface memoryview', lambda: info(fn(Interface(memoryview(bytearray(range(12)))))))
    row('interface array', lambda: info(fn(Interface(np.arange(12, dtype='u1')))))
    for cp in (None, True, False):
        for dt in (None, float):
            row('interface', lambda: protocol(fn, cp, dt))
            row('method', lambda: method(fn, cp, dt))
    row('sequence', lambda: fn([1, 2], copy=False))
    row('bad copy', lambda: fn(Method(), copy='yes'))
    row('bad layout', lambda: fn(Interface(bytes(range(12))), order='C', copy=False))
row('nested', lambda: info(np.array([Interface(b'1234567890'), Interface(b'abcdefghij')])))
row('scalar interface', lambda: info(np.asarray(Interface(b'\x00\x03', shape=(), strides=None))))
row('empty interface', lambda: info(np.asarray(Interface(b'', shape=(0,), strides=None))))
row('layout', lambda: info(np.array(Interface(bytes(range(12)), strides=(2, 6)), order='K')))
row('shape type', lambda: np.asarray(Interface(b'0123456789', shape=[2, 2])))
row('stride mismatch', lambda: np.array(Interface(b'0123456789', strides=(2,))))
row('bad method', lambda: np.asarray(type('Bad', (), {'__array__': lambda self: [1]})()))
row('integral', lambda: float(trapezoid(np.asarray(Method(), dtype=float))))


# Numeric array and asarray Examples.
for f in (lambda: np.array([1, 2, 3]), lambda: np.array([1, 2, 3.0]), lambda: np.array([[1, 2], [3, 4]]),
          lambda: np.array([1, 2, 3], ndmin=2), lambda: np.array([1, 2, 3], dtype=np.complex128),
          lambda: np.asarray([1, 2])):
    row('example', lambda: info(f()))


def reuse():
    a = np.array([1, 2], dtype=np.float32)
    return (np.asarray(a) is a, np.shares_memory(np.asarray(a, dtype=np.float32), a),
            np.shares_memory(np.asarray(a, dtype=np.float64), a), np.shares_memory(a, np.asarray(a, copy=True)))


row('reuse', reuse)
row('byteorder examples', lambda: (np.dtype(np.int16).byteorder, np.dtype(np.int8).byteorder,
                                  np.dtype('<i2').byteorder, np.dtype('>i2').byteorder == '>'))
row('direct buffer', lambda: info(np.asarray(memoryview(bytearray(range(7)))[::-2], copy=False)))
row('readonly copy', lambda: info(np.asarray(np.frombuffer(b'0123', '>i2'), copy=True)))
row('no copy cast', lambda: np.asarray(np.arange(4), dtype='>i2', copy=False))
row('array method', lambda: info(np.arange(4).__array__(dtype='>i2', copy=True)))
row('promote', lambda: [(np.result_type(a), (a + 1).dtype, (-a).dtype)
                        for a in (np.array([1], '>i2'), np.array([2], '>f8'))])


def owner():
    a = np.arange(8, dtype='i2')
    b = np.ndarray(3, dtype='i2', buffer=a[1:], offset=2, strides=(4,))
    a[2] = 8
    b[-1] = 12
    return a.tolist(), b.tolist(), np.shares_memory(a, b), b.base is a


row('owner', owner)


def save_load():
    import io
    f = io.BytesIO()
    np.save(f, np.array([1, -2], '>i2'))
    f.seek(0)
    result = np.load(f)
    return result.dtype.str, result.tolist(), result.tobytes().hex()


row('save load', save_load)


def unaligned(code):
    data = bytearray(b'x' + np.array([3, 1, 2], code).tobytes())
    a = np.frombuffer(data, code, offset=1)
    take = a[np.array([2, 0])]
    a[[0, 2]] = [4, 5]
    return take.tolist(), a.tolist(), np.sort(a).tolist(), data.hex()


for code in ('<f4', '<f8', '>f4', '>f8'):
    row('unaligned gather', lambda: unaligned(code))


class Legacy:
    def __array__(self, dtype=None):
        return np.array([1, 2], dtype=dtype)


def old_signature(cp):
    import warnings
    with warnings.catch_warnings(record=True) as warned:
        warnings.simplefilter('always')
        try:
            result = np.asarray(Legacy(), copy=cp).tolist()
        except Exception as e:
            result = type(e).__name__, str(e)
        return result, [w.category.__name__ for w in warned]


for cp in (True, False, None):
    row('legacy', lambda: old_signature(cp))
row('read-only view', lambda: info(np.asarray(Interface(memoryview(bytes(range(12)))), copy=False)))
row('wrong typestr', lambda: np.asarray(Interface(bytes(12), typestr=None)))
row('bad tuple', lambda: np.asarray(Interface(bytes(12), strides=[2, 4])))
row('invalid offset', lambda: np.asarray(Interface(bytes(12), offset=None)))
row('wrong shape', lambda: np.ndarray(2, shape=2))
row('wrong keyword', lambda: np.ndarray(shape=1, other=2))
