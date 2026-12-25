# A flat iterator as the argument of other NumPy functions, for numeric, complex, string and object arrays, C-contiguous
# and transposed: each takes the elements in C order, as np.asarray(a.flat) gives them. Then the boolean indices a flat
# iterator takes (with a warning) and refuses.
import numpy as np
def show(l,f):
    try: r=f()
    except Exception as e: r=(type(e).__name__,str(e)[:90])
    if isinstance(r,np.ndarray): r=(r.dtype.str,r.shape,r.tolist())
    print(l,r)
mks={"i":lambda: np.arange(6).reshape(2,3),"iT":lambda: np.arange(6).reshape(2,3).T,"s":lambda:np.array([["a","b"],["c","dd"]]),"sT":lambda:np.array([["a","b"],["c","dd"]]).T,
"o":lambda: np.array([[1,"b"],[None,2.5]],object),"oT":lambda: np.array([[1,"b"],[None,2.5]],object).T,"c":lambda:(np.arange(6)*1j).astype("complex64").reshape(2,3).T}
fs={"copy":np.copy,"copyF":lambda f:np.copy(f,"F"),"array":np.array,"asarray":np.asarray,"asanyarray":np.asanyarray,"conc":lambda f:np.concatenate([f,f]),"conc2":lambda f:np.concatenate([f,["x"]]),"concN":lambda f:np.concatenate((f,f),axis=None),
"hstack":lambda f:np.hstack([f,f]),"vstack":lambda f:np.vstack([f,f]),"stack":lambda f:np.stack([f,f]),"cstack":lambda f:np.column_stack([f,f]),"append":lambda f:np.append(f,f),"tile":lambda f:np.tile(f,2),"repeat":lambda f:np.repeat(f,2),
"take":lambda f:np.take(f,[0,1]),"where":lambda f:np.where([True]*len(f),f,f),"unique":np.unique,"sort":np.sort,"argsort":np.argsort,"rev":np.flip,"roll":lambda f:np.roll(f,1),"reshape":lambda f:np.reshape(f,(2,-1)),
"ravel":np.ravel,"transpose":np.transpose,"atl2":np.atleast_2d,"eq":lambda f:np.array_equal(f,f),"list":list,"sum":np.sum,"max":np.max,"size":np.size,"shape":np.shape,"ndim":np.ndim,"delete":lambda f:np.delete(f,0),"insert":lambda f:np.insert(f,0,f[1]),
"full":lambda f:np.full((2,len(f)),f),"bcast":lambda f:np.broadcast_to(f,(2,len(f))),"isin":lambda f:np.isin(f,f),"like":lambda f:np.zeros_like(f),"in":lambda f:(f[1] in f),"squeeze":np.squeeze,"ascont":np.ascontiguousarray,
"nonzero":lambda f:[x.tolist() for x in np.nonzero(f)],"resize":lambda f:np.resize(f,3),"arr2":lambda f:np.array([f,f]),"pad":lambda f:np.pad(f,1),"copy_":lambda f:f.copy(),"setarr":lambda f:(lambda z:(z.__setitem__(slice(None),f),z)[1])(np.empty(len(f),np.asarray(f).dtype)),
"add":lambda f:np.add(f,f),"op+":lambda f:f+1,"r+":lambda f:np.ones(len(f))+f,"astr":lambda f:np.array(f,"U3"),"aobj":lambda f:np.array(f,object),
"idx":lambda f:f[[0,1]],"swap":lambda f:np.expand_dims(f,0)}
SKIP = {(m, n) for m in ('s', 'sT', 'o', 'oT') for n in ('nonzero', 'add', 'op+', 'r+', 'sum', 'max', 'pad')}  # (not supported on string and object arrays yet)
for m,mk in mks.items():
    for n,f in fs.items():
        if (m, n) not in SKIP: show(m+" "+n,lambda:f(mk().flat))

import warnings


def warned(l,f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try: r=f()
        except Exception as e: r=(type(e).__name__,str(e))
        print(l,r,[(x.category.__name__,str(x.message)[:60]) for x in w])
for k in (True,False,np.True_,np.False_,np.array(True),np.array(False),(True,),(np.True_,),(np.array(False),),[True],[np.True_], np.array([True]),np.array([True]*6),(np.array([True]*6),), (True,True), (True,None)):
  for a in (np.arange(6).reshape(2,3), np.arange(6).reshape(2,3).T, np.array(list("abcdef"))):
    f=a.flat; next(f);next(f)
    warned(repr(k),lambda:(f[k],f.index))
    f=a.flat; next(f);next(f)
    def g(): f[k]=5; return a.tolist(),f.index
    warned("set "+repr(k),g)

