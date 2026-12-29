# np.pad's modes, its width by axis and its function as mode, and the real, imaginary and dtype corners beside them.
import warnings

import numpy as np

warnings.simplefilter("ignore")


def t(s):
    try:
        r = eval(s)
        print(s, "=", repr(r), type(r).__name__ if not isinstance(r, np.ufunc) else "ufunc")
    except Exception as e:
        print(s, "!", type(e).__name__, str(e)[:260])


a = np.arange(1, 6)
m = np.arange(6.).reshape(2, 3)
for x in ("a", "m", "np.array([3], np.uint8)", "np.arange(4, dtype=np.float32)"):
    for md in ("linear_ramp", "maximum", "minimum", "mean", "median", "reflect", "symmetric", "wrap", "empty", "edge"):
        if md == "empty":
            t(f"np.pad({x}, 2, '{md}').shape")
            continue
        t(f"np.pad({x}, 2, '{md}')")
        t(f"np.pad({x}, ((1, 7),) * {x}.ndim, '{md}')")
for s in r'''np.pad(a,(2,3),'linear_ramp',end_values=(5,-4))
np.pad(a,2,'mean',stat_length=2)
np.pad(a,(3,3),'reflect',reflect_type='odd')
np.pad(a,1,'foo')
np.pad(a,1,'edge',foo=1)
np.pad(a,1,constant_values=9)
np.pad(m,{-1:(1,2)})
np.pad(m,{0:2},mode='edge')
np.pad(a,1.5)
np.pad([],1,'edge')
np.pad([],1,'wrap')
np.pad(a,-1,'wrap')
np.pad(a,(0,2),lambda v,w,ax,k: v.__setitem__(slice(-w[1],None),7))
np.pad(m,((1,1),(2,2)),'constant',constant_values=((1,2),(3,4)))
np.linalg._linalg.QRResult.__name__
np.linalg.qr([[1.,2],[3,4]]).R.shape
np.tensordot([1,2],[3,4],1)
np.real(3)
np.imag([1,2j])
np.real([1,2])
np.imag(2.5)
np.real(np.float32(2))'''.split("\n"):
    t(s)
