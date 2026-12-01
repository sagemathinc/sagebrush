# Unicode string arrays against NumPy 2.5.1, B155's remaining rows: count_nonzero of strings (an element counts by
# its truth, '' is zero), a sequence set into one element (refused, as NumPy's element setter does; fill too), and
# big-endian '>Un' dtypes (made, kept by copies, views and casts, compared, promoted to native, saved and loaded)
import io
import numpy as np


def t(name, f):
    try:
        print(name, repr(f()))
    except Exception as e:
        print(name, "EXC", type(e).__name__, str(e).split("\n")[0])


# --- count_nonzero: '' is zero, any other string (a space, an interior NUL) is not; a trailing NUL is dropped
u = np.array([['', 'a', '\0', ' '], ['b', '', 'a\0b', '0']])
for f in [lambda: np.count_nonzero(np.array([''])), lambda: np.count_nonzero(u), lambda: np.count_nonzero(u, axis=0),
          lambda: np.count_nonzero(u, axis=1), lambda: np.count_nonzero(u, axis=(0, 1)), lambda: np.count_nonzero(u, axis=0, keepdims=True),
          lambda: np.count_nonzero(u.T), lambda: np.count_nonzero(u[:, ::2]), lambda: np.count_nonzero(np.array('')),
          lambda: np.count_nonzero(np.array('x')), lambda: np.count_nonzero(np.array([], dtype='U3')),
          lambda: np.count_nonzero(np.array([[], []], dtype='U1'), axis=1), lambda: np.count_nonzero(u, axis=2),
          lambda: np.count_nonzero(np.array([0, 1, 2])), lambda: np.count_nonzero(np.array([[0, 1], [0, 2.5]]), axis=0),
          lambda: np.count_nonzero(np.array([None, 0, 'a', ''], dtype=object)), lambda: np.count_nonzero(['', 'a'])]:
    t('count_nonzero', f)


# --- a sequence set into one element: ValueError, the array unchanged
def setone(mk, key, v):
    a = mk()
    try:
        a[key] = v
        return 'ok', a.tolist()
    except ValueError as e:
        return 'ValueError', str(e), a.tolist()


one, zero = lambda: np.array(['a', 'b']), lambda: np.array('x')
for v in [['y'], [], [['y']], ('y',), range(1), np.array(['y']), np.array([['y']]), np.array(['y', 'z']), np.array('y'), 'yz', np.str_('w'), 5]:
    for mk, key in [(one, 0), (one, -1), (one, np.array(0)), (one, (0, ...)), (one, slice(0, 1)), (one, [0]), (one, ...),
                    (zero, ()), (zero, ...)]:
        t(('set', repr(v), repr(key)), lambda: setone(mk, key, v))
a = np.array([['a', 'b'], ['c', 'd']])
t('set2d-row', lambda: setone(lambda: a.copy(), 0, ['y', 'z']))
t('set2d-elem', lambda: setone(lambda: a.copy(), (0, 1), ['y']))
t('set2d-elem-arr', lambda: setone(lambda: a.copy(), (0, 1), np.array(['y'])))


def fill(mk, v):
    a = mk()
    try:
        a.fill(v)
        return 'ok', a.tolist()
    except ValueError as e:
        return 'ValueError', str(e), a.tolist()


for v in [['y'], (), np.array(['y']), np.array('y'), 'yz', 7]:
    for mk in [one, zero]:
        t(('fill', repr(v)), lambda: fill(mk, v))

# --- big-endian '>Un'
for s in ['>U2', '<U2', '=U2', '|U2', 'U2', '>U', '>U0', 'U']:
    d = np.dtype(s)
    print(s, repr(d), d.str, d.byteorder, d.isnative, d.kind, d.char, d.itemsize, d.name, d == '>U2', d == '<U2', d != '>U2')
for d, o in [('<U2', 'S'), ('>U2', 'S'), ('<U2', '>'), ('>U2', '='), ('>U2', '<'), ('>U2', 'L'), ('<U2', 'B'), ('>U2', 'N'),
             ('>U2', '|'), ('>U2', 'I'), ('<U2', 'x'), ('<U2', 1)]:
    t(('newbyteorder', d, o), lambda: np.dtype(d).newbyteorder(o))
t('newbyteorder-default', lambda: np.dtype('>U3').newbyteorder())
print(np.dtype('>U2') == np.dtype('<U2'), np.dtype('>U2') == np.dtype('>U2'), np.dtype('>U2') != np.dtype('<U2'), np.dtype('>U2') == str)
b = np.array(['ab', 'c'], dtype='>U2')
for f in [lambda: b, lambda: b.dtype, lambda: b.tolist(), lambda: str(b), lambda: b[0], lambda: b[0].dtype, lambda: b[:1], lambda: b[[1, 0]],
          lambda: b[::-1], lambda: b.copy(), lambda: b.ravel(), lambda: b.reshape(2, 1), lambda: b.reshape(2, 1).T,
          lambda: np.repeat(b, 2), lambda: np.sort(b), lambda: np.argsort(b), lambda: np.unique(b), lambda: b.item(1),
          lambda: np.array(b), lambda: np.asarray(b), lambda: np.array(b, dtype='<U2'), lambda: np.asarray(b, dtype='U2'),
          lambda: np.array(b, copy=None) is b, lambda: np.array(b, dtype='>U2', copy=None) is b, lambda: np.array(b, dtype='<U2', copy=None) is b,
          lambda: b.astype('<U2'), lambda: b.astype('U2'), lambda: b.astype('>U3'), lambda: b.astype('U'), lambda: b.astype('>U'),
          lambda: b.astype(str), lambda: b.astype(object), lambda: b.astype('>U2', copy=False) is b, lambda: b.astype('<U2', copy=False) is b,
          lambda: b.astype('<U2', casting='no'), lambda: b.astype('<U2', casting='equiv'), lambda: b.astype('>U2', casting='no'),
          lambda: b == 'ab', lambda: b == np.array(['ab', 'x']), lambda: b < 'b', lambda: np.array(['ab', 'c']) == b,
          lambda: np.searchsorted(np.sort(b), 'b'), lambda: np.isin(b, ['c']), lambda: np.where([True, False], b, 'x'),
          lambda: np.where([True, False], b, b), lambda: np.concatenate([b, b]), lambda: np.stack([b]),
          lambda: np.result_type(b), lambda: np.result_type('>U1', '>U3'), lambda: np.promote_types('>U2', '>U2'),
          lambda: np.can_cast('>U2', '<U2'), lambda: np.can_cast('>U2', '<U2', 'no'), lambda: np.can_cast('>U2', '<U2', 'equiv'),
          lambda: np.can_cast('<U2', '>U2', 'no'), lambda: np.can_cast('>U2', '>U2', 'no'), lambda: np.can_cast('>U2', '>U1', 'same_kind'),
          lambda: np.can_cast('>U1', '>U2', 'safe')]:
    t('big', f)
for f in [lambda: np.array(['ab'], dtype='>U1'), lambda: np.array(['ab'], dtype='>U'), lambda: np.array(['ab'], dtype='>U3'),
          lambda: np.array([1.5, 2]).astype('>U3'), lambda: np.array([1, 22]).astype('>U'), lambda: np.array(['1.5'], dtype='>U3').astype(float),
          lambda: np.array(['a', None], dtype=object).astype('>U4'), lambda: np.array(['a', None], dtype=object).astype('>U'),
          lambda: np.empty(2, '>U3'), lambda: np.empty(2, '>U'), lambda: np.zeros((1, 2), '>U2'), lambda: np.ones(1, '>U1'),
          lambda: np.ones(1, '>U'), lambda: np.full(2, 'xy', dtype='>U2'), lambda: np.full(1, 'xy', dtype='>U'), lambda: np.empty((), '>U3'),
          lambda: np.array([['a', 'b']], dtype='>U1', order='F'), lambda: np.asfortranarray(np.array([['a', 'b'], ['c', 'd']], dtype='>U1'))]:
    t('bigmake', f)
c = np.array(['ab', 'c'], dtype='>U2')
c[1] = 'xyz'
c[0] = np.array('q', dtype='<U1')
print(c.tolist(), c.dtype)


# --- save and load keep the byte order: the header's descr and the UTF-32 bytes in it
def saved(x):
    f = io.BytesIO()
    np.save(f, x)
    data = f.getvalue()
    a = np.load(io.BytesIO(data))
    return data[10:data.index(b'}') + 1].decode(), data[-16:].hex(), repr(a), a.flags.writeable


for x in [np.array(['ab', 'c'], dtype='>U2'), np.array(['ab', 'c'], dtype='<U2'), np.array([['a', 'b'], ['c', 'd']], dtype='>U1').T,
          np.array('z', dtype='>U2'), np.array(['\U0001F600'], dtype='>U1')]:
    t('saveload', lambda: saved(x))
