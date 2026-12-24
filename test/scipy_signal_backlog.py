"""Rows for CPython 3.14.10, NumPy 2.5.1 and SciPy 1.18.1 (OpenBLAS Haswell)."""
import sys
sys.tracebacklimit = 0
import warnings
import numpy as np
from scipy import linalg, signal as s

I, Z, x = np.eye(1), np.zeros((1, 1)), np.arange(6.)
i1, u1, i4 = np.array([100, 100, -7], np.int8), np.array([200, 9, 77], np.uint8), np.array([2**30, 5], np.int32)
c1 = np.array([[-1. + 1j]])
c2 = np.array([[-1. + 1j, .5], [0, 2j]]), np.ones((2, 1)), np.ones((1, 2)), Z
sos = [[.5, .25, 0., 1., -.25, 0.]]


def poles(n):
    return ["%.10f%+.10fj" % (z.real, z.imag) for z in s.besselap(n)[1].tolist()]


rows = [
    (20756, "np.convolve(i1[:2], np.array([2, 2], np.int8))"),
    (20756, "np.convolve(i1, i1)"),
    (20756, "np.convolve(u1, u1, 'same')"),
    (20756, "np.convolve(u1, i1)"),
    (20756, "np.convolve(i4, i4)"),
    (20756, "np.convolve(np.array([2**31 - 1] * 2, np.int32), np.array([2**31 - 1] * 2, np.int32))"),
    (20756, "np.convolve(np.array([2**29 + 1, 2**29 + 3], np.int32), np.array([2**28 + 1, 2**28 + 5], np.int32))"),
    (20756, "np.correlate(i1, i1, 'full')"),
    (20756, "np.convolve([True, False, True], [True, True])"),
    (20756, "s.convolve(i1, i1, method='direct')"),
    (20756, "s.zpk2tf(i1, i1, 1)[0]"),
    (20757, "s.convolve([], [1.], method='direct')"),
    (20757, "s.convolve([1.], [], method='direct')"),
    (20757, "s.convolve([1.], [], 'valid', 'direct')"),
    (20757, "s.convolve([], [1.], 'same', 'direct')"),
    (20757, "s.correlate([], [1.], method='direct')"),
    (20757, "s.correlate([1.], [], method='direct')"),
    (20757, "s.lfilter([1.], [1.], [])"),
    (20757, "s.lfilter([1., 2.], [2.], [], zi=[1.])"),
    (20757, "s.lfilter([1., 2.], [1.], np.ones((3, 0)))"),
    (20757, "s.lfilter([1., 2.], [1.], np.ones((0, 3)))"),
    (20757, "s.lfilter([1.], [1., .5], [])"),
    (20757, "s.lfilter([1.], [1.], [1., 2.], axis=3)"),
    (20759, "type(s.lombscargle([1., 2., 4.], [1., 3., 2.], [1.], normalize='amplitude')).__name__"),
    (20759, "s.lombscargle([1., 2., 4.], [1., 3., 2.], [1.])"),
    (20759, "s.chirp(1., .1, 2., 5.)"),
    (20759, "s.chirp(np.array(1.), .1, 2., 5., complex=True)"),
    (20759, "s.gausspulse(np.array(.001), retquad=True, retenv=True)"),
    (20759, "s.convolve(3, 4), s.correlate(2, 1j), s.fftconvolve(True, 2.), s.oaconvolve(np.float32(3), np.int8(4))"),
    (21051, "s.cont2discrete((c1, I, I, Z), .1, method='foh')"),
    (21051, "s.cont2discrete((c1, I, I, Z), .1, method='zoh')[:2]"),
    (21051, "s.cont2discrete(c2, .1, method='foh')"),
    (21051, "s.cont2discrete(c2, 1.5, method='impulse')"),
    (21051, "linalg.expm(np.array([[20j, 3., 1.], [1., -5j, 2.], [0., 1., 7.]])) / 1e3"),
    (21052, "s.convolve2d([[1.]], [[1., 2.]], fillvalue=np.complex64(1j))"),
    (21052, "s.convolve2d(np.ones((1, 1), 'i1'), np.ones((1, 2), 'i1'), fillvalue=np.complex128(2 + 1j))"),
    (21052, "s.correlate2d([[1.]], [[1., 2.]], fillvalue=np.complex64(2))"),
    (21052, "s.convolve2d([[1.]], [[1., 2.]], fillvalue=2 + 0j)"),
    (21052, "s.convolve2d([[1.]], [[1., 2.]], fillvalue=np.array(1j))"),
    (21052, "s.convolve2d([[1j]], [[1., 2.]], fillvalue=np.complex64(1j))"),
    (21052, "s.convolve2d([[1.]], [[1., 2.]], fillvalue=[1, 2])"),
    (21052, "s.convolve2d([[1.]], [[1., 2.]], fillvalue=np.array([]))"),
    (21052, "s.convolve2d([[1]], [[1, 2]], fillvalue=3.7)"),
    (21052, "s.convolve2d(np.ones((1, 1), 'u1'), np.ones((1, 2), 'u1'), fillvalue=-.5)"),
    (21052, "s.convolve2d(np.ones((1, 1), 'u1'), np.ones((1, 2), 'u1'), fillvalue=255.9)"),
    (21052, "s.convolve2d(np.ones((1, 1), 'u1'), np.ones((1, 2), 'u1'), fillvalue=-1.)"),
    (21052, "s.convolve2d(np.ones((1, 1), 'u1'), np.ones((1, 2), 'u1'), fillvalue=256)"),
    (21052, "s.convolve2d(np.ones((1, 1), 'i1'), np.ones((1, 2), 'i1'), fillvalue=-128.9)"),
    (21052, "s.convolve2d(np.ones((1, 1), 'i1'), np.ones((1, 2), 'i1'), fillvalue=128.)"),
    (21052, "s.convolve2d([[1.]], [[1., 2.]], fillvalue=np.array([3]))"),
    (21052, "s.convolve2d(np.ones((1, 1), 'f4'), np.ones((1, 2), 'f4'), fillvalue=np.array([3.]))"),
    (21052, "s.convolve2d(np.ones((1, 1), 'c8'), np.ones((1, 2), 'c8'), fillvalue=np.array(3j))"),
    (21052, "s.convolve2d([[1.]], [[1., 2.]], fillvalue=None)"),
    (21052, "s.upfirdn([1., 2.], [1., 2.], cval=np.complex64(1j))"),
    (21052, "s.upfirdn([1., 2.], [1., 2.], cval=np.complex128(2 + 1j))"),
    (21052, "s.upfirdn([1., 2.], [1j, 2.], cval=np.complex64(2 + 1j))"),
    (21052, "s.upfirdn([1., 2.], [1., 2.], cval=np.array(1j))"),
    (21052, "s.upfirdn([1., 2.], [1., 2.], cval=np.array([1.]))"),
    (21052, "s.upfirdn([1., 2.], [1., 2.], cval=[3.])"),
    (21052, "s.upfirdn([1., 2.], [1., 2.], cval=None)"),
    (21052, "s.upfirdn([1., 2.], [1., 2.], cval='2')"),
    (21053, "poles(3)"),
    (21053, "poles(16)[:3]"),
    (21053, "poles(17)[:3] + poles(17)[-2:]"),
    (21053, "poles(25)"),
    (21053, "abs(s.bessel(16, 1., analog=True, output='zpk')[1][0]).round(8)"),
    (0, "s.tf2zpk([1 + 0j], [1., 2.])"),
    (0, "s.tf2zpk([1.], [2.])"),
    (0, "s.tf2zpk([1.], [2. + 0j])"),
    # Fill values cast to the output type, before their size is checked
    (2, "s.convolve2d(np.ones((1, 1), 'i1'), np.ones((1, 2), 'i1'), fillvalue=np.int64(256))"),
    (2, "s.convolve2d(np.ones((1, 1), 'i1'), np.ones((1, 2), 'i1'), fillvalue=np.uint8(255))"),
    (2, "s.convolve2d(np.ones((1, 1), 'i1'), np.ones((1, 2), 'i1'), fillvalue=np.float64(300.5))"),
    (2, "s.convolve2d(np.ones((1, 1), 'i1'), np.ones((1, 2), 'i1'), fillvalue=np.complex64(256 + 1j))"),
    (2, "s.convolve2d(np.ones((1, 1), 'i1'), np.ones((1, 2), 'i1'), fillvalue=np.float32(np.nan))"),
    (2, "s.convolve2d(np.ones((1, 1), 'i1'), np.ones((1, 2), 'i1'), fillvalue=['5'])"),
    (2, "s.convolve2d(np.ones((1, 1), 'i1'), np.ones((1, 2), 'i1'), fillvalue=[b'5'])"),
    (2, "s.convolve2d(np.ones((1, 1), 'i1'), np.ones((1, 2), 'i1'), fillvalue='5.5')"),
    (2, "s.convolve2d(np.ones((1, 1), 'i1'), np.ones((1, 2), 'i1'), fillvalue=['x'])"),
    (2, "s.convolve2d(np.ones((1, 1), 'i1'), np.ones((1, 2), 'i1'), fillvalue=[np.complex64(2 + 1j)])"),
    (2, "s.convolve2d(np.ones((1, 1), 'i1'), np.ones((1, 2), 'i1'), fillvalue=[np.int64(256)])"),
    (2, "s.convolve2d(np.ones((1, 1), 'i1'), np.ones((1, 2), 'i1'), fillvalue=[1j, 2])"),
    (2, "s.convolve2d(np.ones((1, 1), 'i1'), np.ones((1, 2), 'i1'), fillvalue=['1', '2'])"),
    (2, "s.convolve2d(np.ones((1, 1), 'i1'), np.ones((1, 2), 'i1'), fillvalue=np.array([1., 2.]))"),
    (2, "s.convolve2d(np.ones((1, 1), 'i1'), np.ones((1, 2), 'i1'), fillvalue=np.array([1, 2], 'i1'))"),
    (2, "s.convolve2d(np.ones((1, 1), 'i1'), np.ones((1, 2), 'i1'), fillvalue=np.array(['5']))"),
    (2, "s.convolve2d(np.ones((1, 1), 'i1'), np.ones((1, 2), 'i1'), fillvalue=np.array([5], object))"),
    (2, "s.convolve2d(np.ones((1, 1), 'i1'), np.ones((1, 2), 'i1'), fillvalue=1e30)"),
    (2, "s.convolve2d(np.ones((1, 1), 'i1'), np.ones((1, 2), 'i1'), fillvalue=[[1, 2], [3]])"),
    (2, "s.convolve2d(np.ones((1, 1), 'u1'), np.ones((1, 2), 'u1'), fillvalue=[np.int64(300)])"),
    (2, "s.convolve2d(np.ones((1, 1), 'u1'), np.ones((1, 2), 'u1'), fillvalue=[300])"),
    (2, "s.convolve2d(np.ones((1, 1), 'u1'), np.ones((1, 2), 'u1'), fillvalue=bytearray(b'5'))"),
    (2, "s.convolve2d(np.ones((1, 1), 'u1'), np.ones((1, 2), 'u1'), fillvalue=np.int64(-1))"),
    (2, "s.correlate2d(np.ones((1, 1), 'i1'), np.ones((1, 2), 'i1'), fillvalue=np.int64(256))"),
    (2, "s.correlate2d(np.ones((1, 1), 'i1'), np.ones((1, 2), 'i1'), fillvalue=np.array([1., 2.]))"),
    (3, "s.cont2discrete((np.array([[-1 + 1j]]), np.full((1, 1), 1e18), np.eye(1), np.zeros((1, 1))), 1., 'zoh')[0].round(8)"),
    (3, "s.cont2discrete((np.array([[-1 + 1j]]), np.full((1, 1), 1e18), np.eye(1), np.zeros((1, 1))), 1., 'foh')[0].round(8)"),
    (3, "s.cont2discrete((np.array([[-1., 2.], [.5, -3.]]), np.full((2, 1), 1e18), np.eye(2), np.zeros((2, 1))), 1.)[0].round(8)"),
    (3, "(s.cont2discrete((np.array([[-1 + 1j]]), np.full((1, 1), 1e18), np.eye(1), np.zeros((1, 1))), 1., 'foh')[1] / 1e18).round(8)"),
    (3, "(e := linalg.expm(np.array([[-1 + 1j, 1e18], [0, -2]]))).diagonal().round(8), (abs(e).max() / abs(np.array([[-1 + 1j, 1e18], [0, -2]])).max()).round(8)"),
    (3, "(e := linalg.expm(np.array([[-1., 1e18], [0, -2.]]))).diagonal().round(8), (abs(e).max() / abs(np.array([[-1., 1e18], [0, -2.]])).max()).round(8)"),
    (3, "(e := linalg.expm(np.array([[-1., 0, 1e18], [.5, -2., 1e18], [0, 0, 0]]))).diagonal().round(8), (abs(e).max() / abs(np.array([[-1., 0, 1e18], [.5, -2., 1e18], [0, 0, 0]])).max()).round(8)"),
    (3, "(e := linalg.expm(np.array([[-1 + 1j, 0, 1e18], [.5, -2., 1e18], [0, 0, 0]]))).diagonal().round(8), (abs(e).max() / abs(np.array([[-1 + 1j, 0, 1e18], [.5, -2., 1e18], [0, 0, 0]])).max()).round(8)"),
    (3, "(e := linalg.expm(np.array([[-1., 1e150], [0, -2.]]))).diagonal().round(8), (abs(e).max() / abs(np.array([[-1., 1e150], [0, -2.]])).max()).round(8)"),
    (3, "(e := linalg.expm(np.array([[-1 + 1j, 1e150], [0, -2.]]))).diagonal().round(8), (abs(e).max() / abs(np.array([[-1 + 1j, 1e150], [0, -2.]])).max()).round(8)"),
    (3, "(e := linalg.expm(np.array([[1., 0], [1e150, 1.]]))).diagonal().round(8), (abs(e).max() / abs(np.array([[1., 0], [1e150, 1.]])).max()).round(8)"),
    (3, "(lambda e: (e.diagonal().round(8), (e[0] / [1, 1e9, 1e18, 1e27, 1e34]).round(8)))(linalg.expm(np.array([[1 + 2j, 1e9, 2e9j, 3e9, 1e9], [0, -1 + 1j, 1e9 + 1e9j, 1e9, 5e8], [0, 0, 2 - 1j, 1e9j, 1e9], [0, 0, 0, .5j, -1e9], [0, 0, 0, 0, -2 + 3j]])))"),
    (4, "s.symiirorder2(np.ones(32, 'f4'), .1, 1., 1e-50)[0].round(5)"),
    (4, "s.symiirorder1(np.ones(32, 'f4'), 1., .1, 1e-50)[0].round(5)"),
    (4, "s.symiirorder2(np.ones(100), -1.1, np.pi, .1)[:2].round(3)"),
    (4, "s.symiirorder2(np.arange(100., dtype='f4'), -1.1, 1., .1)[:2] / 1e6"),
    (4, "s.symiirorder2(np.ones(100), -1., 1., .1)[:2]"),
    (4, "s.symiirorder2(np.ones(100), -1., np.pi, .1)[:2]"),
    (4, "s.symiirorder2(np.ones(20), -1.1, 1.)"),
    (5, "s.upfirdn([1., 2.], [1., 2.], cval=np.array('2'))"),
    (5, "s.lfilter([1], [1, 2], np.empty((2, 0), 'i4'), axis=2)"),
    # The kernels: every dtype, short and long operands, states, axes and rows
    (1, "np.convolve(np.arange(1., 8.), [1., -2., 4.], 'same'), np.convolve([1., 2.], np.arange(9.))"),
    (1, "np.convolve(np.arange(9, dtype='f4'), np.ones(4, 'f4')), np.convolve([1 + 1j, 2.], [1j, 3., 1.])"),
    (1, "np.convolve([1., np.nan, 2., 3., 4., 5.], [1., 2.]), np.convolve([1., np.inf, 2.], [0., 1.])"),
    (1, "s.lfilter([1., .5], [2., -.5, .25], x), s.lfilter([1., .5, 1.], [1.], x), s.lfilter([3.], [2.], x)"),
    (1, "s.lfilter([1.], [1., .5, 0., .25], x.reshape(2, 3), axis=0)"),
    (1, "s.lfilter([1., .5], [1., -.5, .25], x.reshape(2, 3), zi=np.ones((1, 2)))"),
    (1, "s.lfilter([1., .5], [1., -.5, .25], x.astype('f4'), zi=np.ones(2, 'f4'))"),
    (1, "s.lfilter(np.array([1., .3], 'f4'), np.array([1., -.7], 'f4'), x.astype('f4'))"),
    (1, "s.lfilter([1., .5j], [1., -.5, .25j], x + 1j, zi=[1j, 2.])"),
    (1, "s.lfilter(np.array([1., .3j], 'c8'), np.array([1., -.7], 'c8'), x.astype('c8'))"),
    (1, "s.sosfilt(sos * 2, x), s.sosfilt(np.array(sos, 'f4'), x.astype('f4')), s.sosfilt(sos, x - 1j)"),
    (1, "s.sosfilt(sos * 2, x.reshape(3, 2), axis=0, zi=np.ones((2, 2, 2)))"),
    (1, "s.medfilt([5, 1, 4, 2, 3, 9, 0], 5), s.medfilt(np.array([3., np.nan, 2., 1.], 'f4'))"),
    (1, "s.upfirdn([1., 2., 3.], x.reshape(2, 3), 3, 2, mode='antireflect'), s.upfirdn([1., 2., 3., 4.], x, 1, 2, mode='wrap')"),
    (1, "s.upfirdn([1j, 2., 3.], x.astype('f4'), 2, 1)"),
]

for number, expression in rows:
    print(">>>", number, expression)
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        try:
            print(repr(eval(expression)))
        except Exception as exc:
            print(type(exc).__name__ + ": " + str(exc))
    for text in dict.fromkeys(w.category.__name__ + ": " + str(w.message) for w in caught if number > 1):
        print(text)
