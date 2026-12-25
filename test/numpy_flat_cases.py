"""Regenerate the adjacent .out with CPython 3.14.10 and NumPy 2.5.1.

A flat iterator as an operand, an assigned value and an index (its 1-D array in each); bools read from bytes other than
0 and 1; swapped, empty and misaligned storage; 64-bit integers over a buffer."""
import sys
sys.tracebacklimit = 0
import warnings
import numpy as np

# Each row: statements, then an expression whose value is printed, or a statement (None), or the error.
ROWS = r'''
F = np.asfortranarray([[1, 2], [3, 4]]); (F + np.array([10, 20]).flat).tolist(), (np.array([10, 20]).flat - F).tolist(), np.multiply(F, np.array([1, 2]).flat).tolist()
F = np.arange(4).reshape(2, 2).T; [x.tolist() for x in divmod(F, np.array([1, 2]).flat)], (F == np.array([0, 3]).flat).tolist(), (F @ np.array([1, 2]).flat).tolist()
(np.zeros((2, 3)).T + np.arange(2).flat).shape
np.zeros((2, 3)).T + np.arange(3).flat
a = np.zeros((2, 2), order='F'); a += np.array([1, 2]).flat; a.tolist()
o = np.array([1, None], object); o[:] = np.array([3, 4]).flat; o.tolist()
o = np.array([1, None], object); o.flat[:] = np.array([3, 4]).flat; o.tolist()
o = np.array([1, None], object); o.flat = np.array([5, 'x'], object).flat; o.tolist()
o = np.array([1, None], object); o[0] = o.flat; o.flat[1] = np.arange(2).flat; [type(x).__name__ for x in o]
o = np.array([1, None], object); o[[0]] = np.arange(1).flat; o.tolist()
o = np.empty(2, object); o.flat[:] = [1, 'x']; o.tolist()
o = np.empty(2, object); o.flat[[0, 1]] = (True, 'x'); o.tolist()
o = np.empty(2, object); o.flat = [2.5, b'x']; o.tolist()
o = np.empty(4, object); o.flat[np.array([True, False, True, True])] = ['a', 1, None]; o.tolist()
o = np.empty((2, 3), object); o.flat[...] = [[1, 'x', 2.5], [None, True, 'y']]; o.tolist()
o = np.empty(4, object); o.flat[::2] = [np.int64(3), 'x']; [type(x).__name__ for x in o]
o = np.empty(4, object); o.flat[1:] = [1, [2, 'x']]; o.tolist()
o = np.empty(2, object); o.flat[:] = np.array(['a', 'b']); [type(x).__name__ for x in o]
o = np.empty(2, object); o.flat[:] = ['a\0', 2**80]; o.tolist()
o = np.empty(2, object); o.flat[:] = 'ab'; o.tolist()
o = np.empty((2, 2), object); o.flat[:] = o.flat = [[1, 'x'], [2, 'y']]; o.T.flat[1:3] = o[0]; o.tolist()
o = np.array([1, None], object); np.concatenate([o.flat, o.flat]).tolist(), np.where([True, False], o.flat, 0).tolist()
s = np.array(['aa', 'bb']); s.flat[0] = ['x', 'y']
s = np.array(['aa', 'bb']); s.flat[0] = np.array(['x'])
s = np.array(['aa', 'bb']); s.flat[0] = ()
s = np.array(['aa', 'bb']); s.flat[True] = ['x', 'y']
s = np.array(['aa', 'bb']); s[0] = ['x']
s = np.array(['aa', 'bb']); s.flat[0] = np.array('zz'); s.flat[1] = 7; s.tolist()
s = np.array(['aa', 'bb']); s[:] = s[::-1].flat; t = s.tolist(); s.flat = s.flat; t, s.tolist(), np.unique(s.flat).tolist(), np.concatenate([s.flat, s]).tolist()
b = np.frombuffer(b'\2\0\3', '?'); (b == True).tolist(), (b + 0).tolist(), (b * 3).tolist(), b.mean(), b.cumsum().tolist(), b.sum(dtype='u1').item(), b.argmax().item(), b.prod().item()
b = np.frombuffer(b'\2\0\3', '?'); (b ^ b[::-1]).tolist(), (b ^ True).tolist(), np.array_equal(b, [True, False, True]), np.unique(b).tobytes(), np.unique(b, return_counts=True)[1].tolist(), (b @ b).item(), np.diff(b).tolist()
b = np.frombuffer(b'\2\0\3', '?'); b.copy().tobytes(), np.sort(b).tobytes(), np.concatenate([b, b[:1]]).tobytes(), b[[2, 0]].tobytes(), np.where(b, b, b).tobytes(), np.maximum(b, b).tobytes()
b = np.zeros(3, bool); u = np.ndarray(3, 'u1', b); u[1:] = 5; (b == True).tolist(), (b + 0).tolist(), b.tobytes()
c = np.array([.1] * 10, '>f4').cumsum(); c.dtype.str, c[-1].item(), np.array([1.1] * 10, '>f4').cumprod()[-1].item()
a = np.array([[1.5, 2], [3, 4]], '>f8'); a.cumsum(1).dtype.str, a.cumsum(0).tolist(), np.add.accumulate(a).dtype.str, a.cumsum(dtype='>f4').dtype.str
c = np.frombuffer(b'', '>f8').cumsum(); c.tolist(), c.dtype.str, np.frombuffer(b'', '>i2').cumprod().dtype.str, np.zeros((0, 2), '>c8').cumsum(1).shape
np.array([], 'u1').reshape(0, 3)[:, ::-1].tobytes(), np.zeros((4, 3))[:0, ::-1].tobytes(), np.array([], bool).reshape(0, 2)[::-1, ::-1].tobytes()
np.ndarray(0, 'u1', np.zeros((4, 3), 'u1')[:0, ::-1]).tolist()
a = np.zeros(3, bool); a.flat[:] = 1j; b = np.zeros(3, bool); b.flat = 1j; c = np.zeros(3, bool); c.flat[0:0] = 1j; a.tolist(), b.tolist(), c.tolist()
np.array(1j, bool).item(), np.array([1j, 0, None], bool).tolist(), np.full(2, 0j, bool).tolist()
a = np.zeros(3, 'u8'); a.flat[5:1] = -1.0 * np.ones(2); a.flat[np.zeros(3, bool)] = -np.ones(1); a.tolist()
a = np.zeros(3, 'u8'); a.flat[5:1] = -1
a = np.zeros(2); a[1] = 1j
a = np.zeros(2); a[:] = [1j, 2]
a = np.zeros(2); a.flat[1] = 1j
a = np.zeros(2); a[0] = np.arange(1).flat
a = np.arange(4); i = a[a.flat].tolist(); a[(np.array([1, 2]).flat,)] = 7; m = a[(a > 5).flat].tolist(); i, a.tolist(), m
a = np.arange(4).reshape(2, 2); a[np.array([0, 1]).flat, np.array([1, 1]).flat].tolist(), a.flat[np.array([1, 2]).flat].tolist(), np.array(['a', 'b'])[np.array([1, 0]).flat].tolist()
np.arange(3)[np.arange(3.).flat]
b = bytearray(range(120)); w = np.ndarray(4, '<c8', b, 60, 9); u = np.ndarray(4, '<c8', b, 50, 16); w.flat[1:] = w; w.flat[1:] = u; b.hex()
a = np.frombuffer(np.array([[5, -3, 2**40], [-2**45, 0, 7]], '<i8').tobytes(), '<i8').reshape(2, 3); a.sum().item(), a.T.sum(0).tolist(), (a[:, ::-1] + 1).tolist(), (a.T + a.T).strides, np.sort(a, None).tolist(), a[a > 0].tolist(), a[::-1, ::2].tolist()
a = np.ndarray((2, 2), '<u8', bytes(range(6)) * 8, 3, (17, 9)); a[0, 0] = 1
b = bytearray(33); a = np.ndarray((2, 2), '<i8', b, 1, (16, 8)); a[:] = [[1, -2], [2**50, -2**51]]; c = a + a.T; a += 1; b[1] = 9; a.tolist(), c.tolist(), a.max().item(), b.hex()
b = bytearray(16); a = np.frombuffer(b, '<i8'); r = [a.sum().item()]; b[0] = 3; r.append(a.sum().item()); a[1] = 4; r + [a.sum().item(), (a * 2).tolist(), b[8]]
a = np.array([[1.25, 2], [3, 4]], '>f4'); [x.dtype.str for x in (np.pad(a, 1), np.pad(a, 1, mode='edge'), np.insert(a, 1, 9, axis=0), np.tile(a, 2), np.tile(a, (2, 1)), np.round(a), np.round(a, 1), np.round(a, -1), a.round())], np.tile(a, 2).tolist(), np.round(a, 1).tolist()
a = np.array([[1.25, 2], [3, 4]], '>f4'); [x.dtype.str for x in (np.fft.fft(a), np.fft.rfft(a), np.fft.irfft(a), np.linalg.inv(a), np.linalg.svd(a)[1], np.linalg.eig(a)[0], np.linalg.eigvals(a.astype('>c8')), np.linalg.lstsq(a.astype('>c8'), a.astype('>c8'), rcond=None)[0])]
a = np.array([[1.25, 2], [3, 4]], '>f4'); np.fft.fft(a, norm='ortho').tolist() == np.fft.fft(a.astype('<f4'), norm='ortho').tolist(), np.linalg.matrix_rank(a.astype('>c8')).item(), np.linalg.det(a).dtype.str
a = np.zeros(0, 'i4'); a.flat[True] = 'x'
a = np.zeros(3, 'u8'); a.flat[3:3] = np.array([1j, -1e300]); a.flat[np.zeros(3, bool)] = np.array([-1j]); a.tolist()
f = np.ones((2, 2), '>f4'); f.cumsum(dtype='>f4').dtype.str, f.trace(dtype='>f4').dtype.str, np.concatenate([f, f], dtype='>f4').dtype.str, np.sum(f, dtype='>u1').item(), np.sum(f, dtype='=f4').item(), np.mean(f).item()
np.sum(np.ones(2), dtype='>f4')
np.ones(2, '>f4').mean(dtype=np.dtype('>f4'))
np.var(np.ones(2), dtype='>f8')
np.ones(2).prod(dtype='>f8')
np.add(np.ones(2), 1, dtype='>f8')
np.sqrt(np.ones(2), dtype='>f8')
np.add.reduce(np.ones(2), dtype='>f8')
np.maximum.accumulate(np.ones(2), dtype='>f8')
np.multiply.outer(np.ones(2), np.ones(2), dtype='>f8')
b = bytearray([2, 0] * 4); v = np.ndarray(8, '?', b); m = np.arange(8) % 3 == 0; r = np.add([1, 0, 1, 0] * 2, 0, out=v, where=m, casting='unsafe'); b.hex(), v.tolist()
a = np.array([2.38793926e-38, .1], '>f4'); repr(a), str(a), repr(np.array([.1 + .2j], '>c8')), repr(np.array([.1], '>f8'))
import warnings; c = warnings.catch_warnings(record=True); w = c.__enter__(); warnings.simplefilter('always'); r = np.arange(4).flat[1.5].item(); x = c.__exit__(None, None, None); r, [(v.category.__name__, str(v.message)) for v in w]
np.arange(4).flat['1'].item()
np.arange(4).flat['x']
'''


def run(row):
    *before, last = row.split('; ')
    g = {'np': np}
    for s in before:
        exec(s, g)
    if ' = ' in last.split('(')[0]:
        exec(last, g)
        return None
    return eval(last, g)


warnings.simplefilter('ignore')
for row in ROWS.strip().split('\n'):
    try:
        print(run(row))
    except Exception as e:
        print(type(e).__name__, str(e).rstrip())
