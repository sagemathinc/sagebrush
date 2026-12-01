# Unicode string arrays against NumPy 2.5.1, B155's remaining rows: count_nonzero of strings (an element counts by
# its truth, '' is zero), and a sequence set into one element (refused, as NumPy's element setter does; fill too)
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
