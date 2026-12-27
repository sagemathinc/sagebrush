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


# Buffer and array-protocol regressions. Keep the original master examples
# separate from the additional compatibility cases.
import array


class Export:
    def __init__(self):
        self.b = bytearray([2, 3])

    def __buffer__(self, flags):
        return memoryview(self.b)


class Optional:
    @property
    def __array_interface__(self):
        raise AttributeError('missing')

    def __array__(self, dtype=None, copy=None):
        return np.array([12])


class Broken(Optional):
    @property
    def __array_interface__(self):
        raise ValueError('broken')


row('export', lambda: np.frombuffer(Export(), 'u1').tolist())
row('export offset', lambda: np.frombuffer(Export(), 'u1', offset=1).tolist())
row('optional', lambda: np.asarray(Optional()).tolist())
row('optional array', lambda: np.array(Optional()).tolist())
row('broken interface', lambda: np.asarray(Broken()))


def casts():
    d = np.frombuffer(bytes(2), '>i2').dtype
    return np.can_cast('i2', d), np.can_cast(d, 'i2', casting='equiv')


row('casts', casts)
row('cast modes', lambda: [(np.can_cast('i2', '>i2', c), np.can_cast('i2', '>i4', c))
                           for c in ('no', 'equiv', 'safe', 'same_kind', 'unsafe')])


def results(code):
    a = np.frombuffer(bytes(2 * np.dtype(code).itemsize), code)
    return a.reshape(1, 2).min(0).dtype.str, np.stack([a]).dtype.str, a.conj().dtype.str


for code in ('>i2', '>f4', '>c8'):
    row('results ' + code, lambda: results(code))


def replace(fn):
    b = bytearray([1, 2])
    a = fn(b)
    b[:] = b'AB'
    a[0] = 9
    return list(b), a.tolist(), a.tobytes().hex()


for fn in (lambda b: np.frombuffer(b, 'u1'), lambda b: np.ndarray(2, 'u1', b), np.asarray,
           lambda b: np.asarray(memoryview(b)[::-1]), lambda b: np.ndarray(2, 'u1', np.asarray(b))):
    row('owner replacement', lambda: replace(fn))


def resize(fn):
    b = bytearray([1, 2])
    a = fn(b)
    b.append(3)
    return list(b)


row('resize', lambda: resize(lambda b: np.frombuffer(b, 'u1')))
row('resize view', lambda: resize(lambda b: np.asarray(b)[1:]))
row('resize copy', lambda: resize(lambda b: np.array(b)))


def release():
    m = memoryview(b'AB')
    a = np.frombuffer(m, 'u1')
    m.release()
    return a.base.tobytes()


row('independent export', release)


def prepend(view):
    a = np.arange(6)
    b = np.array(view(a), ndmin=3, copy=False)
    b[0, 0, 0] = 8
    return a.tolist(), b.strides


for view in (lambda a: a[:3][::-1], lambda a: a.reshape(2, 3).T, lambda a: a[::2]):
    row('prepend', lambda: prepend(view))


def preserve(code, raw):
    a = np.frombuffer(bytes.fromhex(raw), code)
    b = np.frombuffer(bytearray(a.nbytes), code)
    b[:] = a
    return a.copy().tobytes().hex(), b.tobytes().hex(), np.copy(a).tobytes().hex()


row('float bits', lambda: preserve('>f4', '7f800001'))
row('complex bits', lambda: preserve('>c8', '7f800001ff800001'))


def overlapping_flat():
    a = np.ndarray(2, 'u1', bytearray([1]), strides=(0,))
    f = a.flat
    f[0] = 7
    before = int(f[1]), int(a[1])
    a[0] = 8
    return before, int(f[0]), int(f[1])


row('live flat', overlapping_flat)


def overlaps():
    a = np.arange(6)
    return (np.shares_memory(a[::2], a[4:]), np.shares_memory(a[::-2], a[2:3]),
            np.shares_memory(a[::2], a[1::2]))


row('overlap', overlaps)


def numeric(data, **kw):
    return np.asarray(Interface(data, shape=(2,), typestr='|u1', strides=None, **kw)).tolist()


row('array buffer', lambda: np.ndarray(2, 'u1', array.array('B', [7, 9])).tolist())
row('array interface data', lambda: numeric(array.array('B', [7, 9])))
row('descr', lambda: numeric(b'AB', descr=[('', '|u1')]))
row('version', lambda: numeric(b'AB', version=np.int64(3)))


class LegacyTranspose:
    def __array__(self, dtype=None):
        return np.arange(6).reshape(2, 3).T


row('legacy layout', lambda: np.array(LegacyTranspose()).strides)


def descriptor():
    a = np.array([1], 'i2')
    b = np.asarray(a, dtype=np.dtype('i2').newbyteorder('<'), copy=False)
    return a is b, b.dtype.byteorder, np.shares_memory(a, b)


row('descriptor', descriptor)
row('align', lambda: np.frombuffer(bytes(3), 'i2', offset=1).setflags(align=True))
row('empty reverse', lambda: np.asarray(memoryview(b'')[::-1]).shape)


def complex_file(code):
    import io
    f = io.BytesIO()
    np.save(f, np.array([1j, 3-2j], code))
    f.seek(0)
    a = np.load(f)
    return a.dtype.str, a.tolist(), a.tobytes().hex()


for code in ('>c8', '>c16'):
    row('complex file', lambda: complex_file(code))


# These also work on master, which can read the swapped input even
# where constructing its dtype separately isn't supported.
def native_results():
    a = np.frombuffer(bytes(4), '>i2')
    c = np.frombuffer(bytes(8), '>c8')
    return a.reshape(1, 2).min(0).dtype.str, np.stack([a]).dtype.str, c.conj().dtype.str


row('native results', native_results)
row('equivalence', lambda: np.can_cast('i2', np.frombuffer(bytes(2), '>i2').dtype, 'equiv'))


class Both(Export):
    def __array__(self, dtype=None, copy=None):
        return np.array([99])


row('buffer priority', lambda: np.asarray(Both()).tolist())
row('numeric bytes', lambda: [np.asarray(s, dtype=d).tolist()
                               for s, d in [(b'34', '>i2'), (b'1.25', 'f4'), (b'1j', '>c8')]])
row('invalid bytes', lambda: np.asarray(b'\0', dtype='i2'))
row('resize ndarray', lambda: resize(lambda b: np.ndarray(2, 'u1', b)))
row('resize array', lambda: resize(lambda b: np.asarray(b, 'i2')))
row('complex bytes encoding', lambda: np.asarray(b'\xff', dtype='>c8'))


def shifted():
    b = bytearray(10)
    a = np.frombuffer(memoryview(b)[1:9], '>i2').reshape(2, 2).T
    b[:] = bytes(range(10))
    a[1, 0] = -2
    return a.tolist(), b.hex()


def flat_matrix():
    a = np.arange(6).reshape(2, 3).T
    f = a.flat
    a[1, 0] = 9
    f[3] = 8
    return int(f[2]), int(f[3]), a.tolist()


row('shifted owner', shifted)
row('matrix flat', flat_matrix)


def flat_slice():
    a = np.arange(6)
    b = a[::2].flat[:]
    b[0] = 99
    return a.tolist(), b.tolist(), b.flags.owndata


def flat_write():
    a = np.arange(4).reshape(2, 2).T
    f = a.flat
    f[0] = 9
    result = int(f[0]), np.array(f).tolist(), int(np.sum(f))
    x, y, z, w = f
    return result, tuple(map(int, (x, y, z, w)))


def flat_fill():
    a = np.arange(4).reshape(2, 2).T
    a.flat[1:] = 4
    return a.tolist()


row('flat slice copy', flat_slice)
row('flat write conversion', flat_write)
row('flat transposed fill', flat_fill)


def flat_indices(a):
    f = a.flat
    f[1::2] = [7, 8]
    ix = np.array([[0, -1], [1, 0]])[:, ::-1]
    before = f[ix]
    f[ix] = [11, 12, 13]
    index = f.index
    mask = np.array([True, False, False] * 2)[::-1]
    b = f[mask]
    f[mask] = 14
    b[0] = 30
    c = f[::-2]
    c[0] = 40
    return before.tolist(), index, b.tolist(), c.tolist(), a.tolist(), f.copy().tolist()


for view in (lambda a: a, lambda a: np.array(a, order='F'), lambda a: a.T,
             lambda a: a[::-1, ::-1], lambda a: np.arange(13)[1::2]):
    row('flat indices', lambda: flat_indices(view(np.arange(6).reshape(2, 3))))


def flat_protocol(a):
    f = a.flat
    first = int(next(f))
    a[0, 1] = 18
    b = f.__array__(np.dtype('f8'), copy=False)
    c = f.copy()
    c[0] = 22
    return (first, f.index, f.coords, int(next(f)), b.dtype.str, b.flags.num, np.shares_memory(a, b),
            np.copy(f).flags.num, np.asarray(f, dtype='f8').tolist(), a.tolist(), list(map(int, f)))


row('flat protocol C', lambda: flat_protocol(np.arange(6).reshape(2, 3)))
row('flat protocol T', lambda: flat_protocol(np.arange(6).reshape(2, 3).T))
row('flat bool list', lambda: np.arange(2).flat[[True, False]])
row('flat mask size', lambda: np.arange(3).flat[np.array([True, False])])
row('flat bounds', lambda: np.arange(2).flat[-3])


def flat_overlap():
    a = np.arange(4)
    a.flat[::-1] = a
    b = np.ndarray(3, 'u1', bytearray([1]), strides=(0,))
    b.flat[[1, 0]] = [2, 3]
    return a.tolist(), b.tolist()


row('flat overlap', flat_overlap)


def fortran_file():
    import io
    f = io.BytesIO()
    a = np.array([[1j, 2j], [3j, 4j]], '>c8').T
    np.save(f, a)
    raw = f.getvalue()
    f.seek(0)
    return b"'fortran_order': True" in raw, raw[-a.nbytes:].hex(), info(np.load(f))


def native_descriptor():
    a = np.array([1, 2], 'i2')
    d = a.dtype.newbyteorder('=')
    b = np.asarray(a, dtype=d)
    return b is a, b.dtype is d, b.dtype == a.dtype, np.shares_memory(a, b)


row('Fortran complex file', fortran_file)
row('native descriptor', native_descriptor)


def array_resize():
    b = array.array('B', [2, 3])
    a = np.frombuffer(b, 'u1')
    b.append(4)
    return list(b), a.tolist()


def array_lock():
    b = array.array('B', [1, 2, 3, 4])
    a = np.asarray(b)[1:]
    b[1:] = array.array('B', [6, 7, 8])
    a[1] = 9
    errors = []
    for op in (lambda: b.pop(0), lambda: b.__delitem__(slice(None, None, 2)),
               lambda: b.extend([5]), lambda: b.__imul__(2)):
        try:
            op()
        except BufferError as e:
            errors.append(str(e))
    return errors, list(b), a.tolist()


row('array resize', array_resize)
row('array lock', array_lock)


def release_exports(b):
    a = np.frombuffer(b, 'u1')
    m = a.base
    second = np.frombuffer(b, 'u1')
    del a
    second.base.release()
    try:
        b.append(5)
    except BufferError as e:
        held = str(e)
    m.release()
    m.release()
    b.append(6)
    return held, list(b)


row('bytearray release', lambda: release_exports(bytearray([1])))
row('array release', lambda: release_exports(array.array('B', [2, 3])))


def flat_masks(a):
    f = a.flat
    next(f)
    eq, ne, lt = f == 2, f != 0, f < 3
    masks = (eq, ne, lt, f <= 2, f > 2, 2 <= f, f <= np.arange(6), f > a.T.flat)
    before = (int(np.count_nonzero(eq)), int(np.sum(ne)), f.index, f.coords)
    f[eq] = 99
    return before, [(m.dtype.str, m.tolist()) for m in masks], a.tolist(), f.index


for view in (lambda a: a, lambda a: np.array(a, order='F'), lambda a: a.T,
             lambda a: a[:, ::-1], lambda a: np.arange(12)[::2], lambda a: np.arange(7)[1:]):
    row('flat masks', lambda: flat_masks(view(np.arange(6).reshape(2, 3))))


def flat_arithmetic():
    f = np.arange(6).reshape(2, 3).T.flat
    next(f)
    b = np.arange(1, 7)
    q, r = divmod(f, b)
    return ((np.int64(7) - f).tolist(), (f + np.float32(0.5)).tolist(), (f * b).tolist(),
            (b ^ f).tolist(), (f << np.int64(1)).tolist(), int(f @ b), q.tolist(), r.tolist(), f.index)


def flat_ufuncs():
    a = np.arange(6).reshape(2, 3)
    f = a.T.flat
    next(f)
    out = np.full(6, -1)
    np.add(f, a.flat, out=out, where=f > 1)
    mask = (f == 2).flat
    return (out.tolist(), np.negative(f).tolist(), np.square(mask).dtype.str,
            np.add.reduce(f).item(), np.fmin(f, 2).tolist(), np.fmax(f, 2).tolist(), f.index)


def flat_complex():
    f = np.array([1j, 1-1j, 1+1j, complex(0, np.nan), np.inf, 0j])[::-1].flat
    return [m.tolist() for m in (f < 1, f <= 1j, f > 1j, f >= 1, f == f, f != f, np.isinf(f),
                                 np.logical_and(f, 1j), np.logical_or(f, 0), np.logical_xor(f, f))]


def flat_invalid():
    f = np.array([1, complex(np.nan, 0)]).flat
    with np.errstate(invalid='raise'):
        masked = np.less(f, 2, out=np.zeros(2, bool), where=np.array([True, False]))
        try:
            return (f < 2).tolist()
        except FloatingPointError as e:
            return masked.tolist(), str(e)


def flat_functions():
    f = np.array([[2, 0, 1], [4, 3, 5]], order='F').flat
    next(f)
    return (int(np.sum(f)), np.where(f, f, -1).tolist(), np.nonzero(f)[0].tolist(), int(np.argmax(f)),
            np.sort(f).tolist(), np.concatenate((f, f)).tolist(), bool(np.any(f)), bool(np.all(f)), f.index)


def flat_cursor(a):
    f = a.flat
    identity = (iter(f) is f, f is a.flat, f.base is a, type(f).__hash__ is None)
    found = (2 in f, f.index, f.coords)
    rest = list(map(int, f))
    return identity, found, rest, len(f), bool(f), f.index, f.coords, f.copy().tolist()


def flat_conversion():
    a = np.arange(4)
    f = a.flat
    next(f)
    b = f.__array__('f4', copy=True, ignored=True)
    b[1] = 8
    return (hasattr(f, '__array_priority__'), b.dtype.str, a.tolist(), f.index,
            (f == None).tolist(), (f != 'x').tolist(), np.equal(f, None).tolist(), (f == [8]).tolist())


def flat_error(fn):
    try:
        return fn(np.arange(3).flat)
    except Exception as e:
        return type(e).__name__


row('flat arithmetic', flat_arithmetic)
row('flat ufuncs', flat_ufuncs)
row('flat complex', flat_complex)
row('flat invalid', flat_invalid)
row('flat functions', flat_functions)
row('flat cursor', lambda: flat_cursor(np.arange(6).reshape(1, 2, 3).T))
row('flat empty', lambda: flat_cursor(np.arange(0)))
row('flat conversion', flat_conversion)
row('flat hash and dtype', lambda: (flat_error(hash), flat_error(np.result_type)))
row('flat Python scalar', lambda: np.arange(3).flat + 2)
row('flat pair', lambda: np.arange(3).flat * np.arange(3).flat)
row('flat unary', lambda: -np.arange(3).flat)
row('flat invert float', lambda: np.invert(np.arange(3.).flat))
row('flat out', lambda: np.add(np.arange(3), 1, out=np.arange(3).flat))
row('flat string order', lambda: np.arange(3).flat < 'x')


def weak_mask(a, v, x):
    mask = v != x
    delta = np.subtract(v, x)
    v[mask] = 0
    return mask.tolist(), delta.dtype.str, delta.tolist(), a.tolist()


def comparisons(v, x):
    return [m.tolist() for m in (v == x, v != x, v < x, v <= x, v > x, v >= x)]


for label, operand in (('flat', lambda a: a.flat), ('array', lambda a: np.asarray(a.flat))):
    for dt, x in (('c8', 0.1), ('c8', 0.1j), ('c8', 1+0.1j), ('f4', 0.1)):
        a = np.array([1, x, x], dtype=dt)
        row(label + ' weak ' + dt + ' ' + repr(x), lambda: weak_mask(a, operand(a), x))

    v = operand(np.array([0.1, 0.1j], 'c8')[::-1])
    row(label + ' weak order', lambda: comparisons(v, 0.1))
    row(label + ' complex order', lambda: np.less(v, 0.1j).tolist())
    for kind, x in (('scalar', np.float64(0.1)), ('0d', np.array(0.1)), ('vector', np.array([0.1, 0.1]))):
        row(label + ' strong ' + kind, lambda: (comparisons(v, x), (v - x).dtype.str, (x - v).tolist()))
    v = operand(np.array([2**24], 'c8'))
    row(label + ' weak int', lambda: ((2**24 + 1 == v).tolist(), np.subtract(2**24 + 1, v).tolist()))

    for dt, x in (('i1', -129), ('i1', 128), ('u1', -1), ('u1', 256)):
        v = operand(np.array([0, 1], dt))
        row(label + ' compare ' + dt + ' ' + str(x), lambda: comparisons(v, x))
        row(label + ' add ' + dt + ' ' + str(x), lambda: np.add(v, x))
        row(label + ' operator ' + dt + ' ' + str(x), lambda: v + x)

    v = operand(np.array([0, 1], '>u8'))
    row(label + ' swapped uint64', lambda: comparisons(v, -1))

    v = operand(np.array([True, False]))
    row(label + ' bool power', lambda: (np.power(v, 2).dtype.str, np.power(v, 2).tolist()))
    row(label + ' bool square', lambda: (v ** 2).dtype.str)
    v = operand(np.array([3+0.1j]))
    row(label + ' complex product', lambda: (v * np.complex128(0.1+0.1j)).tolist())
    row(label + ' complex floor', lambda: v // np.complex64(1))
    row(label + ' reflected remainder', lambda: np.complex128(1) % v)
    row(label + ' complex remainder', lambda: np.remainder(v, 1))
    with np.errstate(invalid='ignore'):
        row(label + ' zero remainder', lambda: (operand(np.array([1.5])) % np.array([False])).tobytes().hex())
