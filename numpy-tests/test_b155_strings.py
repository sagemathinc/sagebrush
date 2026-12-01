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
# (a complex parsed from '-nan' is a number in arithmetic and arrays too)
for s in ['-nan', '-nan+1j', '(-nan)', '-nan-2j']:
    c = complex(s)
    print(repr(s), repr(c), repr(c + 1), repr(c * 2), np.array([c]).tobytes().hex(), np.array([s]).astype(complex).tobytes().hex(), np.signbit(c.real))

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


# --- third review: a 0-d integer index array (an index array beside other axes: a copy), unique(axis=) ties,
# ravel/flatten 'K' of broadcast views, array(order='K') layout and ndmin views, astype(order=, casting=),
# signature= loops and weak scalars, flat writes with a 0-d boolean index, empty lexsort's axis, repeat of 0-d
# and empty arrays, unique_values of booleans, np.load of a stream of records, isin of strings beside numbers,
# and the overflow warning of a cast that then fails
def own(mk, key):
    def f():
        a = mk(); r = a[key]
        if isinstance(r, np.ndarray) and r.size:
            r[(0,) * r.ndim] = a.flat[3]
        return type(r).__name__, a.tolist()
    return f


for mk in [lambda: np.array([['a', 'b'], ['c', 'd']]), lambda: np.array([[1, 2], [3, 4]])]:
    for key in [np.array(0), (np.array(0), slice(None)), (slice(None), np.array(1)), (np.array(0), np.array(1)),
                (np.array(0), Ellipsis), (np.array(1), None)]:
        t('own', own(mk, key))
t('own1', lambda: type(np.array(['a', 'b'])[np.array(1)]).__name__)
for a in [np.array([['a', 'x'], ['a', 'y']] * 9), np.array([['b', 'x'], ['a', 'y'], ['b', 'x'], ['a', 'a']] * 5),
          np.array([[1.0, 2], [1, 2], [0, 5]] * 3)]:
    t('uaxis', lambda: [x.tolist() for x in np.unique(a, axis=0, return_index=True, return_inverse=True, return_counts=True)])
for a in [np.broadcast_to(np.array([['a', 'b'], ['c', 'd']]).T, (2, 2, 2)), np.broadcast_to(np.array([[1, 2], [3, 4]]).T, (2, 2, 2)),
          np.array(list('abcdefgh')).reshape(2, 2, 2).transpose(1, 2, 0)[:, ::-1], np.broadcast_to(np.array(['a', 'b'])[:, None], (3, 2, 2))]:
    t('ravelK', lambda: (a.ravel('K').tolist(), a.flatten('K').tolist()))
for mk in [lambda s: np.array(list(s)), lambda s: np.array([ord(c) for c in s])]:
    b = mk('abcdefgh').reshape(2, 2, 2).transpose(1, 2, 0)
    t('orderK', lambda: [np.array(b, order=o).strides for o in ('K', 'A', 'C', 'F', None)] + [np.array(b, dtype=object).strides])
    def ndmin():
        a = mk('abcd')[::2]; v = np.array(a, copy=False, ndmin=2); v[0, 0] = a[1]; w = np.array(a, copy=None, ndmin=3)
        return a.tolist(), v.shape, w.shape, w.base is not None
    t('ndmin', ndmin)
a = np.array([['a', 'b'], ['c', 'd']]).T
for f in [lambda: (lambda b: (b is a, b.flags.c_contiguous, b.tolist()))(a.astype('U1', order='C', copy=False)),
          lambda: (lambda b: (b is a, b.flags.f_contiguous))(a.astype('U1', order='F', copy=False)),
          lambda: (lambda b: (b is a, b.flags.f_contiguous))(a.astype('U1', order='A', copy=False)),
          lambda: a.astype('U2', casting='no', copy=False), lambda: a.astype('U2', casting='safe').dtype,
          lambda: a.astype('U1', casting='no', copy=False) is a, lambda: np.array([1.5]).astype(int, casting='safe'),
          lambda: np.array([1.5]).astype(np.float32, casting='same_kind'), lambda: np.array(['12']).astype(int, casting='safe'),
          lambda: np.array(['12']).astype(int, order='F'), lambda: np.array(3).astype('U1', casting='safe'),
          lambda: a.astype('U1', order='x'), lambda: a.astype('U1', casting='bogus')]:
    t('astype', f)


class Eq:
    def __eq__(self, o): return 'yes'
    def __lt__(self, o): return [1]


for f in [lambda: np.equal(np.array([1], 'i1'), 257, signature='bb->?'), lambda: np.equal(np.array([Eq()], dtype=object), 0, signature='OO->O').tolist(),
          lambda: np.equal([1], [1], signature='fi->?', casting='unsafe'), lambda: np.equal([1], [1], signature='ii->O'),
          lambda: np.equal(np.array([Eq(), Eq()], dtype=object), np.array([[0], [1]]), signature='OO->O').tolist(),
          lambda: np.less(np.array([Eq()], dtype=object), 0, signature=(None, None, 'O')).tolist(), lambda: np.equal(Eq(), 0, signature='OO->O'),
          lambda: np.equal(np.array([1], 'u8'), np.array([1]), signature='Qq->?'), lambda: np.equal(np.array([1]), 1.5, signature='bb->?'),
          lambda: np.equal(np.array([1]), True, signature='bb->?', casting='no'), lambda: np.equal(np.array([1.5]), 1, signature='dd->?', casting='safe'),
          lambda: np.equal(np.array([Eq()], dtype=object), 0, signature='OO->O', out=np.empty(1, object)).tolist()]:
    t('sig3', f)


def flat0(k, v):
    def f():
        a = np.array(['a', 'b'])
        with warnings.catch_warnings():
            warnings.simplefilter('ignore')
            a.flat[k] = v
        return a.tolist()
    return f


for k in [np.array(True), np.array(False), 0, 1]:
    for v in ['x', ['x'], np.array(['x']), np.array('x'), ['x', 'y'], []]:
        t('flat0', flat0(k, v))
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter('always')
    np.array(['a', 'b']).flat[np.array(True)] = 'x'
print('flat0 warn', [(x.category.__name__, str(x.message)) for x in w])
for f in [lambda: np.lexsort((np.array([], dtype=str),), axis=1), lambda: np.lexsort((np.array([], dtype=str),), axis=-2),
          lambda: np.lexsort((np.zeros((0, 2), str),), axis=-1), lambda: np.repeat(np.array('a'), 2, axis=0),
          lambda: np.repeat(np.array('a'), 2, axis=-1), lambda: np.repeat(np.array('a'), 2, axis=1), lambda: np.repeat(np.array([], dtype=str), -1),
          lambda: np.repeat(np.array(['a']), -1), lambda: np.repeat(np.zeros((2, 0), str), -1, axis=1), lambda: np.repeat(np.zeros((0, 3), str), -1, axis=1),
          lambda: np.repeat(np.zeros((2, 3), str), 1, axis=2), lambda: np.unique_values([True, False, True]).tolist(), lambda: np.unique_values([True]).tolist()]:
    t('misc3', f)


def records():
    b = io.BytesIO(); np.save(b, np.array(['a'])); np.save(b, np.array([1, 2])); np.save(b, np.array([['xy', 'z']])); b.write(npy2('<U1', False, '(1,)', U4('q'))); b.seek(0)
    return [np.load(b).tolist() for _ in range(4)], len(b.getvalue())


t('records', records)
t('saveU', lambda: (lambda b: (b.getvalue(), np.load(io.BytesIO(b.getvalue()))))((lambda b: (np.save(b, np.array(['h\xe9llo', '\U0001F600'])), b)[1])(io.BytesIO())))
for f in [lambda: np.isin(np.array(['1', '2', 'x']), np.arange(64), kind='sort').tolist(), lambda: np.isin(np.array(['1', '2', 'x']), np.arange(64)).tolist(),
          lambda: np.isin(np.arange(4), np.array(['1', '2']), kind='sort').tolist(), lambda: int(np.isin(np.arange(64), np.array(['1', '2'])).sum()),
          lambda: np.isin(np.array([['1', '2'], ['3', 'y']]), np.arange(64), invert=True).tolist(), lambda: np.isin(np.array(['1.0', '2']), np.arange(64.0)).tolist(),
          lambda: np.isin(np.array(['True', 'x']), np.array([True, False] * 20)).tolist(), lambda: np.isin(np.array(['a']), np.array(['a', None], object)).tolist()]:
    t('isin3', f)


def overcast(vals, dt):
    def f():
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter('always')
            try:
                r = np.array(vals).astype(dt).tolist()
            except ValueError as e:
                r = 'ValueError'
        return r, [str(x.message) for x in w]
    return f


for vals, dt in [(['3.5e38', 'bad'], np.float32), (['3.5e38', '1', '-3.5e38'], np.float32), (['1', '3.5e38', '3.5e38', 'x'], np.float32),
                 (['3.5e38+1j'], np.complex64), (['3.5e38+1j', 'x'], np.complex64)]:
    t('overcast', overcast(vals, dt))


# --- fourth review: short stream reads, isin's unique values, astype order= bytes and K layout, the object
# comparison loop's out=, ndmin strides of a view, Unicode saves in Fortran order and of lone surrogates, a 0-d
# True flat write on an empty array
class Short(io.BytesIO):
    def __init__(self, data, cap):
        super().__init__(data)
        self.cap = cap

    def read(self, n=-1):
        return super().read(n if n is None or n < 0 else min(n, self.cap))


def short(arrs, cap):
    def f():
        b = io.BytesIO()
        for x in arrs:
            np.save(b, x)
        s = Short(b.getvalue(), cap)
        return [np.load(s).tolist() for _ in arrs]
    return f


for arrs, cap in [([np.array([7])], 16), ([np.arange(40)], 128), ([np.array(['ab', 'c']), np.arange(3)], 6), ([np.array(['xyz'] * 30)], 7)]:
    t('short', short(arrs, cap))
for f in [lambda: np.isin(['-0.0'], [0.0, -0.0] * 16).tolist(), lambda: np.isin(['0.0'], [0.0, -0.0] * 16).tolist(),
          lambda: np.isin(['-0.0', '0.0'], [-0.0, 0.0] * 16).tolist(), lambda: np.isin(np.array([0.0, -0.0] * 16), ['-0.0'] * 40).tolist()[:2],
          lambda: np.isin(np.array([0.0, -0.0] * 16), ['0.0'] * 40).tolist()[:2], lambda: np.isin(['nan', '1'], [np.nan, 1.0] * 16).tolist(),
          lambda: np.isin(np.array([['1', 'x'], ['1', '2']]), np.arange(64), invert=True).tolist(), lambda: np.isin(np.array([], dtype=str), np.arange(64)).tolist()]:
    t('isin4', f)
at = np.array([['a', 'b'], ['c', 'd']]).T
kt = np.array(list('abcdefgh')).reshape(2, 2, 2).transpose(1, 2, 0)
for f in [lambda: at.astype('U1', order=b'C', copy=False).strides, lambda: at.astype('U2', order=b'c', casting='safe').strides,
          lambda: at.astype('U1', order=b'F', copy=False).strides, lambda: at.astype('U1', order=None, copy=False).strides,
          lambda: at.astype('U1', order=b'', copy=False), lambda: at.astype('U1', order=bytearray(b'C')), lambda: at.astype('U1', order=1),
          lambda: kt.astype('U2', order='K', casting='safe').strides, lambda: kt.astype('U1', order='K', casting='no').strides,
          lambda: kt.astype('U2', casting='same_kind').tolist(), lambda: at.astype('U2', order='K', casting='safe').strides,
          lambda: np.array(list('abcdefgh')).reshape(2, 4)[:, ::-2].astype('U2', casting='safe').strides]:
    t('astype4', f)


class Count:
    n = 0

    def __eq__(self, o):
        Count.n += 1
        return Count.n


def objloop(ins, out, **kw):
    def f():
        Count.n = 0
        try:
            r = np.equal(np.array(ins, object), 0, signature='OO->O', out=out, **kw)
            return r.tolist(), Count.n
        except Exception as e:
            return type(e).__name__, str(e), Count.n
    return f


for ins, out, kw in [([Count()], np.empty(2, object), {}), ([Count()] * 2, np.full(2, 9, dtype='U2'), {}), ([Count()] * 2, np.full(2, 9, dtype='U2'), {'casting': 'unsafe'}),
                     ([Count()] * 2, (np.full(2, 9, dtype='i8'),), {}), ([Count()] * 2, np.full(2, 9, dtype='?'), {}), ([Count()] * 2, np.empty(3, object), {}),
                     ([Count()] * 2, np.empty(1, object), {}), ([[Count()], [Count()]], np.empty(3, object), {}), ([Count()] * 2, np.empty((2, 2), object), {})]:
    t('objloop', objloop(ins, out, **kw))
t('objloop2', lambda: np.equal(np.array([1, 2], object), np.array([1, 2, 3], object), signature='OO->O'))
for f in [lambda: np.array(np.array(list('abcd'))[::2], copy=False, ndmin=3).strides, lambda: np.array(np.array(list('abcdefgh')).reshape(2, 4)[:, ::2], copy=False, ndmin=4).strides,
          lambda: np.array(np.array(list('abcdefgh')).reshape(2, 4).T, copy=False, ndmin=3).strides, lambda: np.array(np.arange(8)[::2], copy=False, ndmin=3).strides,
          lambda: np.array(np.arange(8.).reshape(2, 4)[:, ::2], copy=False, ndmin=3).strides, lambda: np.array(np.array(list('abcdefgh')).reshape(2, 4)[::-1, ::2], copy=False, ndmin=3).strides,
          lambda: np.array(np.array(list('abcdefgh'), dtype=object)[::2], copy=False, ndmin=3).strides]:
    t('ndmin4', f)


def saveload(x):
    def f():
        b = io.BytesIO()
        np.save(b, x)
        r = np.load(io.BytesIO(b.getvalue()))
        return r.tolist(), r.ravel('A').tolist(), bool(r.flags.f_contiguous), bool(r.flags.c_contiguous), b.getvalue()[:60]
    return f


for x in [at, np.array(['\ud800', 'x\udfff']), np.array([['\ud800', 'b'], ['c', '\U0001F600']]).T, kt, np.array(['ab', 'c'])[::-1]]:
    t('saveF', saveload(x))


def flatempty(a, k, v):
    def f():
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter('always')
            try:
                a.flat[k] = v
                r = a.tolist()
            except Exception as e:
                r = (type(e).__name__, str(e))
        return r, [x.category.__name__ for x in w]
    return f


for a, v in [(np.array([], dtype=str), 'x'), (np.array([], dtype=str), ['x', 'y']), (np.array([], dtype=str), []), (np.array([], dtype=float), 1.0),
             (np.array([], dtype=float), [1.0, 2.0]), (np.zeros((0, 3), str), 'x'), (np.array([], dtype=object), 'x')]:
    t('flatempty', flatempty(a, np.array(True), v))
    t('flatempty', flatempty(a, np.array(False), v))


# --- the object loop's lanes in NumPy's iterator order (K: by the operands' strides, out's too; an axis flipped
# where out is given and every stride along it is negative or 0), a result laid out in that order
def fobj(shape):
    # (an F-contiguous object array: np.empty's order= is not kept by sagebrush's numpy yet)
    return np.empty(shape[::-1], object).T


def objfull(shape, order='C'):
    a = fobj(shape) if order == 'F' else np.empty(shape, object)
    a[...] = Count()
    return a


def objorder(a, b=0, out=None):
    def f():
        Count.n = 0
        r = np.equal(a, b, signature='OO->O', out=out)
        return r.tolist(), bool(r.flags.c_contiguous), bool(r.flags.f_contiguous)
    return f


for a, b, out in [([Count()], 0, fobj((2, 2))), (objfull((2, 2), 'F'), 0, None), (objfull((2, 3))[:, ::-1], 0, None),
                  (objfull((3, 2)).T, np.zeros((2, 3), object), None), ([[Count()], [Count()]], np.zeros((1, 3), object), np.empty((2, 3), object)[:, ::-1]),
                  (objfull((2, 3))[:, ::-1], 0, np.empty((2, 3), object)[:, ::-1]), ([Count()], 0, np.empty(3, object)[::-1]),
                  (objfull((2, 3))[::-1, ::-1], 0, np.empty((2, 3), object)[::-1, ::-1]), (objfull((2, 3), 'F')[::-1], 0, fobj((2, 3))[::-1]),
                  (objfull((2, 3, 4)).transpose(1, 2, 0), 0, None), ([Count()], 0, np.empty((2, 3, 4), object).transpose(2, 0, 1)),
                  (objfull((2, 3), 'F'), np.zeros((2, 3), object), fobj((2, 3))), (objfull((2, 2), 'F'), [[0, 0], [0, 0]], None),
                  (objfull((4, 6))[::2, ::3], 0, None), (np.array([['a', 'b'], ['c', 'd']]).T, np.array([Count()], object), None),
                  (np.array([Count()], object), 0, np.empty((), object))]:
    t('objorder', objorder(a, b, out))


class Ret:
    def __init__(self, f):
        self.f = f

    def __eq__(self, o):
        return self.f(o)


# --- each result cast into out in turn (a failed cast leaves the earlier lanes written); into U as NumPy's
# UNICODE_setitem: bytes decoded as ASCII, a 0-d array its item, a sequence refused
def objcast(v, dt, rhs=0):
    def f():
        out = np.full(2, np.array(0).astype(dt), dtype=dt)
        try:
            np.equal(np.array([Ret(v if callable(v) else lambda o: v)], object), rhs, signature='OO->O', casting='unsafe', out=out)
            return out.tolist()
        except Exception as e:
            return type(e).__name__, str(e), out.tolist()
    return f


for v in [b'abc', b'\xff', 'abcdef', [1, 2], (1,), np.array([1, 2]), np.array(5), np.array('ab'), None, True, 1.5, 300, b'8', np.str_('xy'),
          {1: 2}, range(2), bytearray(b'ab'), np.float32(2.5)]:
    t('objcastU', objcast(v, 'U3'))
for dt in ['i8', 'f8', '?', 'U3']:
    t('objcastpart', objcast(lambda o: 10 if o == 1 else 'bad' if dt != 'U3' else [1], dt, np.array([1, 2], object)))
    t('objcastpart', objcast(lambda o: 'bad' if o == 1 else 10 if dt != 'U3' else [1], dt, np.array([1, 2], object)))


# --- an input cast to object first copied (contiguous) when 0-d or 1-d of at most 8192, as NumPy's
# check_for_trivial_loop, so a reversed one doesn't flip the lanes; past 8192, or after a 2-d input's cast, not
def objhead(a, b, out):
    def f():
        Count.n = 0
        return np.equal(a, b, signature='OO->O', casting='unsafe', out=out).ravel().tolist()[:3]
    return f


for n in [3, 8192, 8193]:
    t('objcopy', objhead([Count()], np.arange(n)[::-1], np.empty(n, object)[::-1]))
t('objcopy', objhead(np.zeros((1, 3), int)[:, ::-1], np.array(Count(), object), np.empty((1, 3), object)[:, ::-1]))
t('objcopy', objhead(np.zeros(3, int)[::-1], np.array(Count(), object), np.empty(3, object)[::-1]))


# --- an array-like operand of the object loop converted once
class Arr:
    calls = 0

    def __array__(self, dtype=None, copy=None):
        Arr.calls += 1
        return np.array([1, 2])


t('objarrlike', lambda: (np.equal(Arr(), [1, 2], signature='OO->O').tolist(), Arr.calls))


# --- into U: a mapping proxy or a generic alias is no sequence, a bytes subclass decoded as bytes
class Bsub(bytes):
    def decode(self, *a, **k):
        return 'custom'


import types
for v in [types.MappingProxyType({1: 2}), Bsub(b'abc'), types.MappingProxyType({}), Bsub(b'\xff')]:
    t('objcastU8', objcast(v, 'U8'))
t('objcastU8', objcast(lambda o: list[int], 'U8'))
