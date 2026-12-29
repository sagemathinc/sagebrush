# The functions of numpy._parts and their neighbours: modf, frexp, ldexp, logaddexp2, the products of vectors along one axis
# (vecdot, matvec, vecmat), isreal, iscomplex, trim_zeros, rollaxis, compress, extract, unwrap, matrix_transpose, the views
# of numpy.lib.stride_tricks, cumulative_sum's and cumulative_prod's initial, and isclose and clip as NumPy 2.5.1 has them.
import warnings

import numpy as np

warnings.simplefilter("ignore")
I, N = np.inf, np.nan
x = np.array([0., -0., 1., -1.5, 3.7, -2.25, 1e300, 5e-324, 2.5e-310, I, -I, N])


def t(s):
    try:
        r = eval(s)
        print(s, "=", repr(r), type(r).__name__ if not isinstance(r, np.ufunc) else "ufunc")
    except Exception as e:
        print(s, "!", type(e).__name__, str(e)[:260])


for s in r'''np.modf(x)
np.modf(3.5)
np.modf(-0.5)
np.modf(np.float32(2.75))
np.modf([1,2])
np.modf(x.astype(np.float32))
np.modf(1j)
np.modf()
np.modf(x,1)
np.frexp(x)
np.frexp(8.0)
np.frexp(np.float32(0.1))
np.frexp(np.arange(5))
np.frexp(x.astype(np.float32))
np.frexp(1j)
np.frexp(x[2:4].reshape(1,2))
np.ldexp(0.5,3)
np.ldexp(1.0,2.0)
np.ldexp(x,-3)
np.ldexp(x,1000)
np.ldexp([1.1,1.3,-1.7],[-1073,-1060,-1074])
np.ldexp(np.float32(1.3),-140)
np.ldexp(np.float32(1.5),[1,2])
np.ldexp(5e-324,[1,52,1074,1075])
np.ldexp(1e308,[-2000,10**9])
np.ldexp(1j,2)
np.ldexp(1.0,True)
np.logaddexp2(1,2)
np.logaddexp2(x,1.)
np.logaddexp2([1.,I,-I],[1.,I,-I])
np.logaddexp2(np.float32(1),np.float32(2.5))
np.logaddexp2.reduce([1.,2.,3.])
np.logaddexp2.reduce([])
np.logaddexp2
np.vecdot([1,2,3],[4,5,6])
np.vecdot([[1,2],[3,4]],[1,1j])
np.vecdot([1j,2],[1,1j])
np.vecdot(np.ones((2,3)),np.ones((2,4)))
np.vecdot(np.arange(6).reshape(2,3),np.arange(6).reshape(2,3),axis=0)
np.vecdot(1,2)
np.vecdot([1.,2],[3,4.],[0])
np.matvec([[1,2],[3,4]],[5,6])
np.matvec(np.ones((3,2,2)),[1,2.])
np.matvec([1,2],[1,2])
np.vecmat([1j,2],[[1,2],[3,4]])
np.vecmat([1,2],[[1,2,3],[4,5,6]])
np.matvec([[1,2]],[1,2,3])
np.matvec([[1,2]],[1,2],axis=0)
np.isreal([1+1j,1+0j,4.5,3,2])
np.isreal(3)
np.iscomplex([1+1j,1+0j,4.5])
np.iscomplex(3)
np.iscomplex([1,2])
np.isreal(1j)
np.trim_zeros([0,0,1,2,0,3,0])
np.trim_zeros(np.array([0,0,1,2,0]),'f')
np.trim_zeros((0,0))
np.trim_zeros(np.array([[0,0,0],[0,1,0],[0,0,2]]))
np.trim_zeros(np.array([[0,0,0],[0,1,0]]),axis=1)
np.trim_zeros([0,1],'x')
np.trim_zeros([0,1,0],axis=(0,0))
np.rollaxis(np.ones((3,4,5,6)),3,1).shape
np.rollaxis(np.ones((3,4,5,6)),1,4).shape
np.rollaxis(np.ones((3,4)),1,9)
np.rollaxis(np.ones((3,4)),5)
np.compress([0,1],[[1,2],[3,4],[5,6]],axis=0)
np.compress([False,True,True],[[1,2],[3,4],[5,6]],axis=0)
np.compress([0,1],[[1,2],[3,4]])
np.array([1,2,3]).compress([1,0,1])
np.compress([[1]],[1])
np.compress([0,0,0,0,1],[1,2])
np.extract([0,1,1],[5,6,7])
np.unwrap([0.,1.,7.,14.])
np.unwrap([0,2,4,1],period=5)
np.unwrap([[0,.7,7],[1,2,9.]],axis=0)
np.matrix_transpose([[1,2],[3,4]])
np.matrix_transpose([1])
np.lib.stride_tricks.sliding_window_view(np.arange(6),3)
np.lib.stride_tricks.sliding_window_view(np.arange(12).reshape(3,4),(2,2))
np.lib.stride_tricks.sliding_window_view(np.arange(4),5)
np.lib.stride_tricks.sliding_window_view(np.arange(4),(1,2))
np.lib.stride_tricks.sliding_window_view(np.arange(4),2,axis=0).flags.writeable
np.lib.stride_tricks.as_strided(np.arange(6),(2,3),(16,8))
np.lib.stride_tricks.sliding_window_view(np.arange(9.)[::-2],2)
np.linalg.vecdot([1,2],[3,4])
np.linalg.tensordot([1,2],[3,4],axes=1)
np.linalg.matrix_transpose([[1,2]])
np.rint([1.5+2.5j,-0.5-1.5j])
np.rint(1j)
np.nextafter(1.,2.,out=np.zeros(()))
np.cumulative_sum([[1,2],[3,4]],axis=1,include_initial=True)
np.cumulative_prod([1,2,3],include_initial=True)
np.cumulative_sum(x=[1])
np.intersect1d(ar1=[1,2],ar2=[2])
np.modf.nout
np.modf.nin
np.frexp
np.ldexp
np.vecdot.signature
np.vecdot
np.round.__name__
np.around.__name__
np.ndarray.compress.__name__
np.vecdot.__name__'''.split("\n"):
    t(s)
o1, o2 = np.zeros(3), np.zeros(3)
r = np.modf([1.5, 2.5, 3.25], o1, o2)
print(r[0] is o1, o1, o2)
e = np.zeros(2, int)
r = np.frexp([3., 4.], out=(None, e))
print(r, e, r[1] is e)
o = np.zeros((2, 2))
print(np.modf(1.5, o), np.modf([1.5, 2.25], None, o), np.frexp(3, o))
t("np.modf(np.zeros((3, 2)), o)")
o = np.zeros(2)
print(np.ldexp([1., 2.], [1, 2], out=o) is o, o)
# (every finite double is its own parts)
rng = np.random.default_rng(7)
y = np.frombuffer(rng.bytes(8000), dtype=np.float64)
y = y[np.isfinite(y)]
m, k = np.frexp(y)
print(np.array_equal(np.ldexp(m, k), y), bool(((np.abs(m) >= 0.5) & (np.abs(m) < 1)).all()))
f, w = np.modf(y)
print(np.array_equal(f + w, y))
with np.errstate(all="raise"):
    t("np.ldexp(1.0, 2000)")
    t("np.ldexp(1.0, -2000)")
    t("np.ldexp(1.0, -1040)")
# isclose: an infinity is close to itself alone, and unsigned integers and bools don't wrap
for s in r'''np.isclose(1.0, np.inf)
np.isclose([1, np.inf, np.nan], [np.inf, np.inf, np.nan])
np.isclose([1, np.nan], [2, np.nan], equal_nan=True)
np.allclose([1.0, 2.0], [np.inf, 2.0])
np.isclose([True, False], [True, True])
np.isclose(np.uint8(1), np.uint8(2))
np.isclose(np.array([1, 2], np.uint8), np.array([2, 2], np.uint8), atol=1)
np.isclose(1, 1.0)
np.isclose([0.0, 3.0], [1.0, 1.0], atol=1, rtol=0)
np.isclose([1.], [1.], atol=np.nan)
np.isclose([1, 2], [1, 3], atol=[0, 1])
np.testing.assert_allclose(np.array([True]), np.array([True]))
np.clip([1, 2, 3], min=2)
np.clip([1, 2, 3], 2)
np.clip([1, 2, 3], 1, 2, min=2)
np.clip([1, 2, 3], None, 2)
np.clip([1, 2, 3], foo=2, min=1)
np.ma.is_masked(np.ones(2))
isinstance(np.ones(2), np.ma.MaskedArray)'''.split("\n"):
    t(s)
