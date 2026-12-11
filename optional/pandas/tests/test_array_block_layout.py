import pandas as pd
import numpy as np
for dtype in ('float32','float64'):
    for kind in ('together','separate','dict-copy-false','deep-copy','shallow-copy'):
        x=pd.Series([.1,2.],dtype=dtype);y=pd.Series([np.nan,2.5],dtype=dtype)
        f=pd.DataFrame({'x':x,'y':y})
        if kind in ('separate','deep-copy','shallow-copy','separate-empty'):
            f=pd.DataFrame({'x':x});f['y']=y
        if kind=='dict-copy-false':f=pd.DataFrame({'x':x,'y':y},copy=False)
        if kind=='deep-copy':f=f.copy(deep=True)
        if kind=='shallow-copy':f=f.copy(deep=False)
        if kind=='iloc':f=f.iloc[:]
        if kind=='loc':f=f.loc[:]
        if kind in ('empty','separate-empty'):f=f.iloc[:0]
        for tag,fill in [('omitted',None),('none',None),('float',3.5),('int',3),('text','missing'),('string-number','7'),('npfloat',np.float32(3.5)),('np64',np.float64(3.5)),('bytes',b'fill'),('nan',np.nan),('npnan',np.float32(np.nan))]:
            for copy in (False,True):
                a=f.to_numpy(dtype=str,copy=copy) if tag=='omitted' else f.to_numpy(dtype=str,na_value=fill,copy=copy)
                print(dtype,kind,tag,copy,str(a.dtype),a.shape,a.flags.writeable,a.tolist())

# Direct replacement proves separate blocks; unshared in-place writes retain the known block.
# Derived views and shared-write uncertainty are pinned against the base separately.
for dtype in ('float32','float64'):
    for kind in ('unshared','column-write'):
        f=pd.DataFrame({'x':pd.Series([.1,2.],dtype=dtype),'y':pd.Series([np.nan,2.5],dtype=dtype)})
        if kind=='shallow':other=f.copy(deep=False)
        if kind=='iloc-view':other=f.iloc[:]
        if kind=='loc-view':other=f.loc[:]
        if kind=='column-write':f['x']=pd.Series([.25,2.],dtype=dtype)
        else:f.iloc[0,0]=.25
        a=f.to_numpy(dtype=str,na_value=None)
        print('write-layout',dtype,kind,str(a.dtype),a.flags.writeable,a.tolist())
