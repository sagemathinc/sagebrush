# Unicode string arrays against NumPy 2.5.1: NUL padding in scalars and comparisons, copy= of array, asarray
# and astype, ravel/flatten order=, flat writes (overlapping, cycling, noncontiguous), complex64 text, the sign
# of '-nan', full's unsized U, sort tie order, np.load of string .npy files, comparison signature=, lexsort,
# U promotion and casting rules, where, searchsorted, unique, isin, repeat, float32 overflow in a cast, and
# repr widths of astral characters
import io
import warnings
import numpy as np


def t(name, f):
    try:
        print(name, repr(f()))
    except Exception as e:
        print(name, "EXC", type(e).__name__, str(e).split("\n")[0])


# --- trailing NULs: a U scalar's text, and a string compared with a U array
for v in ['a\0', '\0\0', 'a\0b\0', '', 'a\0 ', '\0a']:
    s = np.str_(v)
    print(repr(s), len(s), s.dtype, repr(str(s)), repr(s.item()), repr(format(s)), repr('%s' % s), repr(s + 'x'))
print(repr(np.array([np.str_('a\0')], dtype=object)))
print(np.array('a') == 'a\0', np.array(['a']) == 'a\0', np.array(['a']) < 'a\0', np.array(['a\0b']) == 'a\0b\0\0',
      np.equal(np.array(['a']), 'a\0'), np.array(['a']) != 'a\0', 'a' == np.str_('a\0'))
# --- a list NumPy makes an object array of: the object loop
a = np.array(['a', 'b'])
for f in [lambda: a == ['a', None], lambda: a != ['a', None], lambda: a < ['b', None], lambda: ['a', None] == a,
          lambda: a == ['a', {}], lambda: np.equal(a, ['a', None]), lambda: a == [['a', None]], lambda: a == ['a', 2 ** 70]]:
    t('objcmp', f)

# --- copy=
for mk in [lambda: np.array(['a', 'bc']), lambda: np.array([1.5, 2]), lambda: np.array(['a', None], dtype=object)]:
    a = mk()
    for c in [True, None, False, 0, np.True_]:
        t(('array', c), lambda: np.array(a, copy=c) is a)
        t(('array-dt', c), lambda: np.array(a, dtype=a.dtype, copy=c) is a)
        t(('asarray', c), lambda: np.asarray(a, copy=c) is a)
        t(('asarray-U5', c), lambda: np.asarray(a, dtype='U5', copy=c).dtype)
        t(('astype', c), lambda: a.astype(a.dtype, copy=c) is a)
        t(('astype-str', c), lambda: a.astype(str, copy=c) is a)
        t(('list', c), lambda: np.array(['a'], copy=c))
a = np.array(['a', 'bc'])
for d in ['U2', '<U2', a.dtype, 'U', str, np.str_, 'U0']:
    print(repr(d), np.asarray(a, dtype=d) is a, a.astype(d, copy=False) is a, np.array(a, dtype=d, copy=None) is a)
r = np.asarray(a, dtype='U2')
print(r.base is a)
r[0] = 'z'
print(a.tolist())
for f in [lambda: np.array(np.float64(1), copy=False), lambda: np.array(5, copy=False), lambda: np.array(['a'], copy='x'),
          lambda: np.array(np.arange(3), dtype=np.int32, copy=False), lambda: np.array(np.arange(3)[::2], copy=None).base is not None,
          lambda: np.array(np.arange(3), copy=False, ndmin=2).shape, lambda: np.asarray(np.str_('a'), copy=False)]:
    t('copy', f)
a = np.array(['a'])
np.asarray(a, copy=True)[0] = 'b'
np.array(a, copy=None)[0] = 'c'
print(a.item(), a.astype(str, copy=False) is a)

# --- ravel and flatten order=
for mk in [lambda: np.array([['a', 'b'], ['c', 'd']]), lambda: np.arange(6.).reshape(2, 3), lambda: np.array([[1, None], [3, 4]], dtype=object)]:
    a = mk()
    for o in 'CFAK':
        print(o, a.ravel(o).tolist(), a.flatten(o).tolist(), np.ravel(a, o).tolist(), a.T.ravel(o).tolist(), a.T.flatten(o).tolist())
    for o in ['x', 'FF', 1, 'f', b'F', None]:
        t(('order', o), lambda: (a.ravel(o).tolist(), a.flatten(o).tolist()))
a = np.arange(24).reshape(2, 3, 4)
print(a.transpose(1, 2, 0).ravel('K'), a[:, ::-1, ::2].ravel('K'), a.transpose(2, 0, 1)[::-1].ravel('K')[:8])
s = np.array([['a', 'b'], ['c', 'd']])
r = s.ravel('F')
r[0] = 'y'
print(s.tolist())

# --- flat writes: the value read as written (overlap), repeated when short; noncontiguous arrays written through
for mk in [lambda: np.array(['a', 'b', 'c', 'd']), lambda: np.arange(4.), lambda: np.array([1, 2, None, 4], dtype=object)]:
    def f1():
        a = mk(); a.flat[:] = a[::-1]; return a.tolist()
    def f2():
        a = mk(); a.flat = a[::-1]; return a.tolist()
    def f3():
        a = mk(); a.flat[1:] = a[:3]; return a.tolist()
    def f4():
        a = mk(); a.flat[[0, 1, 2, 3]] = a[::-1]; return a.tolist()
    def f5():
        a = mk().reshape(2, 2); a.T.flat[1] = a[0, 0]; return a.tolist()
    def f6():
        a = mk().reshape(2, 2); a.T.flat[:] = a.ravel()[::-1]; return a.tolist()
    def f7():
        a = mk().reshape(2, 2); a.T.flat = [a[0, 0]]; return a.tolist()
    def f8():
        a = mk(); a.flat[:] = a[:2]; return a.tolist()
    def f9():
        a = mk(); a.flat = a[1:]; return a.tolist()
    def f10():
        a = mk().reshape(2, 2); f = a.T.flat; f[1] = a[1, 1]; return f[1], a.tolist()
    def f11():
        a = mk(); a.flags.writeable = False; a.flat[0] = a[1]
    for i, f in enumerate([f1, f2, f3, f4, f5, f6, f7, f8, f9, f10, f11]):
        t(('flat', i + 1), f)
    for key in [5, -1, (1,), Ellipsis, np.array([True, False]), 'x', np.array([[0, 1], [1, 0]])]:
        def g():
            a = mk(); a.flat[key] = a[3]; return a.tolist()
        t(('flatkey', repr(key)), g)
a = np.arange(4.)
t('single', lambda: a.flat.__setitem__(1, [7, 8]))
o = np.array([1, 2], dtype=object)
o.flat[1] = ['7', '8']
print(o.tolist())

# --- complex64 text: float32's digits
for v in [1e6, 1e5, 123456.7, 1e-5, 0.1, -1e6, 1e6 + 2e7j, 3.4e38, complex(0, 1e6), complex(-0.0, 1e6), complex(1e16, 1)]:
    c = np.complex64(v)
    print(str(c), repr(c), np.array([c], dtype=str).item(), np.array([c]).astype(str).item(), np.array([c, 'x']).tolist())

# --- '-nan' keeps its sign bit
for s in ['-nan', 'nan', '-NaN', '+nan', ' -nan ']:
    for dt in [float, np.float32, complex]:
        a = np.array([s]).astype(dt)
        print(repr(s), dt.__name__, a.tobytes().hex(), np.signbit(a.real).tolist())
print(np.signbit(float('-nan')), np.signbit(complex('-nan').real))

# --- np.full and full_like with an unsized U: U1
for d in ['U', str, np.str_, 'U0', '<U', np.dtype('U'), 'U3', None]:
    t(('full', d), lambda: np.full(2, 'abc', dtype=d))
    t(('full5', d), lambda: np.full(2, 12345, dtype=d))
    t(('full_like', d), lambda: np.full_like(np.array(['abcd']), 'xyzzy', dtype=d))

# --- sort kinds: NumPy's introsort for quicksort and heapsort alike, its order of ties
for n in [5, 16, 17, 40]:
    a = np.array(['a'] * n)
    for k in [None, 'quicksort', 'heapsort', 'stable', 'mergesort', 'q', 'Heap']:
        print(n, k, np.argsort(a, kind=k).tolist())
b = np.array(list('cabbacbacbbaacbcbaabcacbbabcabcbabacbacb'))
for k in [None, 'heapsort', 'stable']:
    print(k, np.argsort(b, kind=k).tolist(), np.argsort(b.reshape(5, 8), kind=k, axis=0).tolist())
    print(np.sort(b, kind=k).tolist() == sorted(b.tolist()))
for a in [np.array('a'), np.array(5), np.array(['b', 'a'])]:
    for f in [lambda: np.argsort(a), lambda: np.argsort(a, axis=0), lambda: a.argsort(), lambda: np.argsort(a, kind='x'),
              lambda: np.sort(a, kind=1), lambda: np.argsort(a, axis=1)]:
        t('argsort', f)

# --- np.load of string .npy files: C and Fortran order, either byte order, 0-d and empty
def npy(descr, fortran, shape, items, n, order='little'):
    header = "{'descr': '%s', 'fortran_order': %s, 'shape': %s, }" % (descr, fortran, shape)
    header += " " * (64 - (10 + len(header) + 1) % 64) + "\n"
    body = b"".join(b"".join(ord(c).to_bytes(4, order) for c in s.ljust(n, "\0")) for s in items)
    return b"\x93NUMPY\x01\x00" + bytes([len(header) & 255, len(header) >> 8]) + header.encode("latin1") + body


for data in [npy('<U1', False, '()', ['a'], 1), npy('<U1', False, '(1,)', ['a'], 1), npy('<U1', False, '(2, 1)', ['a', 'b'], 1),
             npy('<U1', True, '(2, 2)', ['a', 'c', 'b', 'd'], 1), npy('<U3', True, '(2, 2)', ['a\0b', '', '\U0001F600', 'é'], 3),
             npy('<U2', False, '(2, 0, 2)', [], 2), npy('>U2', False, '(2,)', ['ab', 'c'], 2, 'big')]:
    a = np.load(io.BytesIO(data))
    print(isinstance(a, np.ndarray), a.shape, a.tolist(), a.flags.writeable, repr(a == 'a'))
    a[...] = 'z'
    print(a.tolist())
f = np.asfortranarray(np.array([['a', 'b'], ['c', 'd']]))
print(f.flags.f_contiguous, f.tolist())

# --- comparison signature= and dtype=object
a = np.array(['a', 'b'])
for sig in ['OO->O', 'OO->?', ('O', 'O', 'O'), (object, object, object), (object, object, None), 'O', 'UU->?', '??->?',
            'ii->?', (None, None, object), 'OO->Q', 'dd->?']:
    t(('eq', sig), lambda: np.equal(a, 'a', signature=sig))
    t(('lt', sig), lambda: np.less(a, ['b', 'a'], signature=sig))
    t(('num', sig), lambda: np.equal(np.arange(2), 1, signature=sig))
t('both', lambda: np.equal(a, 'a', signature='OO->O', dtype=object))
t('dt', lambda: np.equal(a, 'a', dtype=object))
for c in ['i', 'Q', 'I', 'h', 'b', 'H', 'L', 'p', 'P']:
    print(c, np.dtype(c))

# --- lexsort
for f in [lambda: np.lexsort(np.array(['a\0b'])), lambda: np.lexsort(np.array(['b', 'a', 'c'])),
          lambda: np.lexsort(np.array([['b', 'a', 'c'], ['x', 'x', 'y']])), lambda: np.lexsort((['b', 'a', 'c'], ['x', 'x', 'y'])),
          lambda: np.lexsort(np.array(5)), lambda: np.lexsort([np.array('a'), np.array('b')]),
          lambda: np.lexsort(np.array([[[3, 1], [2, 0]], [[0, 0], [1, 1]]])),
          lambda: np.lexsort(np.array([[[3, 1], [2, 0]], [[0, 0], [1, 1]]]), axis=0), lambda: np.lexsort(('b', 'a')),
          lambda: np.lexsort([]), lambda: np.lexsort((np.array([1, 2]), np.array([1, 2, 3]))),
          lambda: np.lexsort((np.array(['b', 'a', 'b', 'a'] * 5), np.array([1] * 20))),
          lambda: np.lexsort(np.array([[3, 1], [2, 0]]), axis=2), lambda: np.lexsort((np.array([1.0, np.nan, 0.5]), np.array([1, 1, 1])))]:
    t('lexsort', f)

# --- U promotion and casting
ds = ['U1', 'U2', 'U', 'i1', 'u8', 'i8', 'f4', 'f8', 'c8', '?', 'O']
for x in ds:
    for y in ds:
        if 'U' in x + y:
            t(('rt', x, y), lambda: (np.result_type(x, y), np.promote_types(x, y)))
            print(x, y, [np.can_cast(x, y, c) for c in ['no', 'equiv', 'safe', 'same_kind', 'unsafe']])
for x in ['?', 'i1', 'i4', 'i8', 'u1', 'u8', 'f4', 'f8', 'c8', 'c16', 'O']:
    print(x, [[np.can_cast(x, y, c) for y in ['?', 'i1', 'i8', 'u1', 'u8', 'f4', 'f8', 'c8', 'c16', 'O']] for c in ['no', 'safe', 'same_kind']])
for args in [(np.array(['ab']), 5), (5, np.array(['ab'])), (np.array(['ab']), np.arange(2), 5.0), (np.arange(2), 5.0, np.array(['ab'])),
             (5, 'U1', 2.0), (1j, 5, np.arange(2), 'U1'), (np.array(['ab']), True), ('U2', 1j), (np.array(['ab']), np.float32(1)),
             (np.str_('abc'), 'U1'), ('U1', np.int8(3)), ('U1', np.arange(3, dtype=np.uint16))]:
    t('rtx', lambda: np.result_type(*args))
t('cca', lambda: np.can_cast(np.array(['ab']), 'U1'))

# --- numeric == string arrays, either way round
n, s = np.array([1, 2]), np.array(['1', 'b'])
for f in [lambda: n == s, lambda: s == n, lambda: n != s, lambda: s != n, lambda: np.array(1.5) == np.array('a'),
          lambda: n == np.array(['1', 'b', 'c'])]:
    t('numstr', f)

# --- negative dimensions
for d in ['U1', object, float, 'U']:
    for sh in [(0, -1), (-1,), -1, (2, -3), (0,)]:
        t((d, sh), lambda: (np.empty(sh, d).shape, np.zeros(sh, d).shape, np.ones(sh, d).shape))
        t((d, sh, 'full'), lambda: np.full(sh, 'x' if d != float else 1.0, d).shape)

# --- a 0-d integer array index is an integer
for a in [np.array(['a', 'b']), np.arange(2), np.array([None, 1], dtype=object), np.array([['a', 'b'], ['c', 'd']])]:
    for f in [lambda: a[np.array(0)], lambda: a[np.array(1), ...], lambda: a[(np.array(0),)], lambda: a[np.array([0])],
              lambda: a[np.array(0, dtype=np.uint8)], lambda: a[np.int64(1)]]:
        t('idx0', f)
    if a.ndim > 1:
        for f in [lambda: a[np.array(1), np.array(0)], lambda: a[np.array(1), 0], lambda: a[np.array(1), :], lambda: a[:, np.array(1)]]:
            t('idx0', f)
    b = a.copy()
    b[np.array(0)] = b[np.array(1)]
    print(b.tolist())

# --- searchsorted: strings and numbers compared as strings; side checked
a = np.array(['a', 'ab', 'b'])
for f in [lambda: np.searchsorted(np.array(['a']), 1), lambda: np.searchsorted(a, 'abc'), lambda: np.searchsorted(a, 'abc', side='right'),
          lambda: np.searchsorted(a, ['a', 'b', 'c']), lambda: np.searchsorted(a, np.array([1, 2])), lambda: np.searchsorted(a, 1.5),
          lambda: np.searchsorted(a, 'a', side='x'), lambda: np.searchsorted(np.arange(3), 'a'), lambda: np.searchsorted(a, 'b', sorter=[2, 0, 1]),
          lambda: a.searchsorted('ab'), lambda: np.searchsorted(a, [['a'], ['b']]), lambda: np.searchsorted(np.arange(5), 2, side='R'),
          lambda: np.searchsorted(np.arange(5), 2, side=None), lambda: np.searchsorted(a, 'a\0')]:
    t('searchsorted', f)

# --- where: None and Python objects, numeric arrays with strings
for f in [lambda: np.where(False, 'a', None), lambda: np.where(True, 'a', None), lambda: np.where(False, 'a', np.array(1)),
          lambda: np.where([True, False], np.array(['ab', 'c']), np.array([1.5, 2.5])), lambda: np.where(False, 'a', 1),
          lambda: np.where(False, 1.5, 'a'), lambda: np.where(False, None, None), lambda: np.where(True, None, 2),
          lambda: np.where([True, False], 'a', [None, 1]), lambda: np.where(True, 'a'), lambda: np.where([1, 0]),
          lambda: np.where(False, np.array(['a']), np.array([True])), lambda: np.where(False, 'a', np.int8(3)),
          lambda: np.where(False, 'a', [1, 2])]:
    t('where', f)

# --- unique: sorted= and NumPy 2's wrappers (the sorted results; unsorted where NumPy sorts too)
for a in [np.array(['b', 'a', 'c', 'a', 'b']), np.array([3, 1, 2, 1, 3]), np.array([3.0, np.nan, 1.0, np.nan]),
          np.array([['b', 'a'], ['a', 'c']]), np.array([], dtype=str), np.array('z'), np.array(['a', 'a'])]:
    for f in [lambda: np.unique(a, sorted=False, return_counts=True), lambda: np.unique(a, sorted=False, return_index=True, return_inverse=True),
              lambda: np.unique(a, sorted=True), lambda: np.unique_counts(a), lambda: np.unique_inverse(a), lambda: np.unique_all(a)]:
        t('unique', f)
    if a.dtype.kind in 'fO' or len(np.unique(a)) < 2:
        t('unique_values', lambda: (np.unique_values(a), np.unique(a, sorted=False)))
t('uv', lambda: np.unique_values(['a', 'a']))
t('ue', lambda: np.unique(np.array([1.0, np.nan, np.nan]), equal_nan=False))

# --- isin kind=
for args, kw in [((['a'], ['a']), dict(kind='sort')), ((['a'], ['a']), dict(kind='table')), (([1, 5], [1, 2]), dict(kind='table')),
                 (([1.5], [1]), dict(kind='table')), ((['a'], ['a']), dict(kind='x')), (([1], [1]), dict(kind=None)),
                 ((['a'], ['a']), dict(kind=1)), (([True], [False]), dict(kind='table'))]:
    t(('isin', kw), lambda: np.isin(*args, **kw))

# --- repeat: one count or one each, never negative
for a in [np.array(['a', 'b']), np.array([1, 2]), np.array([None, 1], dtype=object)]:
    for f in [lambda: np.repeat(a, [-1, 2]), lambda: np.repeat(a, -1), lambda: np.repeat(a, [1, 2, 3]), lambda: np.repeat(a, [1]),
              lambda: np.repeat(a, [2, 0]), lambda: a.repeat([1, -2]), lambda: np.repeat(a.reshape(1, 2), [1, 3], axis=1),
              lambda: np.repeat(a.reshape(1, 2), [1, 3, 4], axis=1), lambda: np.repeat(a, [[1, 2]]), lambda: np.repeat(a, 1.5)]:
        t('repeat', f)


# --- a string's float32 cast past its range: inf, with NumPy's overflow warnings
def w(f):
    with warnings.catch_warnings(record=True) as ws:
        warnings.simplefilter('always')
        try:
            r = f()
        except Exception as e:
            r = type(e).__name__
    return r, [(x.category.__name__, str(x.message)) for x in ws]


for f in [lambda: np.array(['3.4028235677973366e38']).astype(np.float32), lambda: np.array(['3.5e38', '4e38', '1']).astype(np.float32),
          lambda: np.array(['inf', '1e10']).astype(np.float32), lambda: np.array(['3.5e38+1j']).astype(np.complex64),
          lambda: np.array(['3.5e38']).astype(np.float64)]:
    print(w(f))
with np.errstate(over='ignore'):
    print(w(lambda: np.array(['3.5e38']).astype(np.float32)))
with np.errstate(over='raise'):
    print(w(lambda: np.array(['3.5e38']).astype(np.float32)))

# --- repr widths count code points
for n in [5, 10, 12, 30]:
    print(repr(np.array(['\U0001F600'] * n)))
    print(repr(np.array(['a\U0001F600b'] * n, dtype=object)))
print(np.array(['\U0001F600\U0001F600'] * 20))

# --- order= with copy=: C and F a layout to have (copy=False refused where it needs a copy); a copy of A or K as F
# as an F-contiguous source
a = np.array([['a', 'b'], ['c', 'd']])
for src in [a, a.T, np.arange(4.).reshape(2, 2), np.arange(4.).reshape(2, 2).T]:
    for o in ['F', 'C', 'A', 'K', None]:
        for c in [False, None, True]:
            t(('order', o, c), lambda: (lambda r: (r is src, r.flags.f_contiguous, r.flags.c_contiguous, r.tolist()))(np.array(src, order=o, copy=c)))
            t(('asorder', o, c), lambda: (lambda r: (r is src, r.flags.f_contiguous, r.flags.c_contiguous))(np.asarray(src, order=o, copy=c)))
t('list-F', lambda: (lambda r: (r.flags.f_contiguous, r.tolist()))(np.array([['a', 'b'], ['c', 'd']], order='F')))
t('order-x', lambda: np.asarray(a, order='x'))


# --- a list of booleans indexing a flat iterator: refused, as NumPy's
def fb(key):
    def f():
        b = a.copy(); b.T.flat[key] = ['x', 'z']; return b.tolist()
    return f


for key in [[True, False, True, False], [True, False], np.array([True, False, True, False])]:
    t('flatbool', fb(key))

# --- comparison signature=: each input cast to the loop's type first
for f in [lambda: np.equal(np.array([16777217], 'i8'), np.array([16777216], 'i8'), signature='ff->?').tolist(),
          lambda: np.equal(np.array(['a']), 'a\0', signature='OO->O').tolist(), lambda: np.equal(np.array(['a']), 'a', signature='OO->O', casting='no'),
          lambda: np.equal(np.array(['a']), 'a', signature='UU->?', casting='no').tolist(), lambda: np.less(np.array([1.5]), 2, signature='ii->?'),
          lambda: np.less(np.array([1.5]), 2, signature='ii->?', casting='unsafe').tolist(), lambda: np.equal(np.array([1, 2]), [1, None], signature='OO->?').tolist(),
          lambda: np.equal(np.array(['a', 'b']), 'a\0', signature=(None, None, object)).tolist()]:
    t('sig', f)

# --- empty lexsort, repeat's array counts, where with np.str_, kind beside stable=, isin of unhashable objects
k = np.array([], dtype=str)
for f in [lambda: np.lexsort((k, k)), lambda: np.lexsort((np.zeros((2, 0)), np.zeros((2, 0)))),
          lambda: np.repeat(['a', 'b'], np.array([1.9, 2.1])), lambda: np.repeat(['a', 'b'], [1.9, 2.1]), lambda: np.repeat(['a', 'b'], np.array(2.0)),
          lambda: np.repeat(['a', 'b'], np.float64(1.5)), lambda: np.repeat(['a', 'b'], np.array([True, False])),
          lambda: np.where(False, np.str_('a'), 1), lambda: np.where(False, 1, np.str_('a')), lambda: np.where(True, np.str_('a'), 'b'),
          lambda: np.sort(np.array(['b', 'a']), kind='x', stable=True), lambda: np.sort(np.array(['b', 'a']), kind='heapsort', stable=True),
          lambda: np.sort(np.array(['b', 'a']), stable=True), lambda: np.argsort(np.array(['b', 'a']), kind='stable', stable=False),
          lambda: np.isin(np.array(['a', 'b']), np.array(['a', {}], dtype=object), kind='sort'),
          lambda: np.isin(np.array(['a', {}], dtype=object), ['a']), lambda: np.isin(np.array([[1], {}], dtype=object), [[1]])]:
    t('misc', f)


# --- np.load: a Fortran-order file is F-contiguous; a payload shorter than its shape refused
def npy2(descr, fortran, shape, body):
    h = "{'descr': '%s', 'fortran_order': %s, 'shape': %s, }" % (descr, fortran, shape)
    h += " " * (64 - (10 + len(h) + 1) % 64) + "\n"
    return b"\x93NUMPY\x01\x00" + bytes([len(h) & 255, len(h) >> 8]) + h.encode() + body


U4 = lambda s: b"".join(ord(c).to_bytes(4, 'little') for c in s)
for d in [npy2('<U1', True, '(2, 2)', U4('acbd')), npy2('<f8', True, '(2, 2)', np.arange(4.).tobytes()),
          npy2('<U1', False, '(2,)', U4('a')), npy2('<f8', False, '(2,)', np.arange(1.).tobytes()), npy2('<U1', False, '(1,)', U4('ab'))]:
    t('load', lambda: (lambda r: (r.ravel('A').tolist(), r.flags.f_contiguous, r.flags.c_contiguous, r.flags.owndata, r.flags.writeable))(np.load(io.BytesIO(d))))
