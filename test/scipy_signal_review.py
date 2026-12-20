"""Review cases for CPython 3.14.10, NumPy 2.5.1 and SciPy 1.18.1 (OpenBLAS Haswell)."""
import sys
sys.tracebacklimit = 0
import numpy as np
from scipy import signal as s

x = np.arange(50.)
ones = np.ones(64, dtype=np.float32)
freqs = np.linspace(0, np.pi, 9, dtype=np.float32)
a = s.StateSpace([[-1]], [[1]], [[1]], [[0]])
rows = [
    (1, 'np.abs(np.array([1.3913377234543893e308+1.138367228280864e308j])).tolist()'),
    (1, 'np.abs(np.array([1.7686961829842075e308+3.2158112417894683e307j])).tolist()'),
    (2, 'np.abs(np.array([2+5j])).tolist()'),
    (3, 'float(np.abs(np.array(3+2j)))'),
    (4, 's.dlsim(([1],[1,-.5],1),[1,2,3],t=[1,2,3])[1].ravel()'),
    (4, 's.dlsim(([1],[1,-.5],1),[1,2,3],t=[0,2,2])'),
    (4, 's.dlsim(([1],[1,-.5],1),[1,2,3],t=[0,2,1])'),
    (4, 's.dlsim(([1],[1,-.5],1),[1,2,3],t=[0,2])'),
    (4, "s.dlsim(([1],[1,-.5],1),[3],t=[0])[1].ravel()"),
    (4, 's.dlsim(([1],[1,-.5],1),[3],t=[2])[1].shape'),
    (5, 's.square(np.array([3*np.pi],np.float32))'),
    (5, 's.sawtooth(np.array([6*np.pi],np.float32))'),
    (6, 's.symiirorder1(np.arange(30.),1,.5)[:2]'),
    (6, 's.symiirorder2(x,.5,1.)[-2:]'),
    (7, 's.symiirorder2(x,.5,np.pi)[[0,1,-2,-1]]'),
    (7, 's.symiirorder2(x,.5,0.)[[0,1,-2,-1]]'),
    (8, 's.symiirorder2(x.astype(np.float32),.5,1.).dtype'),
    (8, 's.symiirorder2(x.astype(np.float32),.5,1.)[[0,1,-2,-1]]'),
    (8, 's.cspline2d(np.ones((12,12),np.float32),lamb=.1).dtype'),
    (8, 's.symiirorder2(x+1j,.5,1.)'),
    (9, "s.cont2discrete(([1],[1,1]),.1,method='foh')[0]"),
    (10, '(a+a).A'),
    (10, '(a+a).B'),
    (11, 's.abcd_normalize(A=np.ones((1,1),np.float32),D=0)[0].dtype'),
    (11, 's.abcd_normalize(A=np.ones((1,1),np.float32),D=np.array(0))[0].dtype'),
    (12, 's.medfilt([1.,np.nan,2.,3.])'),
    (12, 's.medfilt([np.nan,2.,1.,3.])'),
    (12, 's.medfilt([1.,2.,3.,np.nan,5.,6.,7.],5)'),
    (13, 's.medfilt([1.,2.,3.],3.)'),
    (13, 's.medfilt([1.,2.,3.],[3,3])'),
    (14, "s.savgol_filter(np.ones(31),31,14,mode='nearest')[0]"),
    (14, 's.savgol_coeffs(31,14).sum()'),
    (15, 's.savgol_filter([1.,2.,4.],3,1,deriv=2)'),
    (16, 's.convolve2d([[True]],[[True]])'),
    (16, 's.correlate2d([[True]],[[True]])'),
    (16, 's.convolve([[True,False]],[[True,True]])'),
    (16, 's.convolve([True],[True])'),
    (17, 's.upfirdn([1,2],[1,2],cval=1j)'),
    (17, 's.convolve2d([[1]],[[1,2]],fillvalue=1j)'),
    (17, 's.convolve2d([[1j]],[[1,2]],fillvalue=1j)'),
    (18, 's.lfilter([1.],[1.,-.5],[1.],axis=1)'),
    (18, 's.fftconvolve([1],[1],axes=[0.])'),
    (18, 's.sepfir2d([1.,2.,3.],[1.],[1.])'),
    (19, 's.bessel(16,.3)[0].shape'),
    (19, 's.bessel(16,.3)[0]'),
    (19, 's.bessel(16,.3)[1]'),
    (19, 's.bessel(30,.3)[0].shape'),
    (19, 's.bessel(20,.3)[1][[0,1,-2,-1]]'),
    (20, '__import__("scipy.fft",fromlist=["fftshift"]).fftshift(np.arange(5))'),
    (20, 'np.allclose(s.detrend([1.,2.,3.,4.,5.]),0)'),
    (21, 'max(float(np.max(abs(s.symiirorder2(ones,.5,w)))) for w in freqs)'),
    (21, 's.symiirorder2(ones,.5,freqs[-1])[-2:]'),
    (22, 's.symiirorder1(ones,1.,1.-1e-10)'),
    (22, 's.symiirorder1(ones,1.,.9,.01)[:3]'),
    (23, 's.symiirorder1(np.arange(32.).reshape(16,2).T,1.,.5,.125)[:,:2]'),
    (24, 's.symiirorder1(np.arange(32.)[::2],1.,.5,.125)[:2]'),
]

for number, expression in rows:
    print(">>>", number, expression)
    try:
        print(repr(eval(expression)))
    except Exception as exc:
        print(type(exc).__name__ + ": " + str(exc))
