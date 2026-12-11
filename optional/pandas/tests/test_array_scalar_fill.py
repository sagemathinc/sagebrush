import pandas as pd
import numpy as np

def frame(dtype):
    f=pd.DataFrame({'x':pd.Series([.1,2.],dtype=dtype)})
    f['y']=pd.Series([np.nan,2.5],dtype=dtype)
    return f
frames=[('float32',frame('float32')),('float64',frame('float64')),('mixed',pd.DataFrame({'x':[1,2],'y':pd.Series([.1,np.nan],dtype='float32')}))]
fills=[('np32',np.float32(3.5)),('np64',np.float64(3.5)),('npint',np.int64(3)),('npbool',np.bool_(True)),('bytes',b'fill'),('float',3.5),('none',None)]
for name,f in frames:
    for tag,fill in fills:
        # Same-dtype separate None needs block tracking; the base behavior is preserved until then.
        if fill is None and name != 'mixed':
            continue
        a=f.to_numpy(dtype=str,na_value=fill,copy=True)
        print(name,tag,str(a.dtype),a.tolist())
        a[0,0]='abcdefghijklmnopqrstuvwx'
        print('write',name,tag,a[0,0])

# Consolidated None must preserve the base's values, float32 precision and Unicode assignment capacity.
for dtype in ('float32','float64'):
    f=pd.DataFrame({'x':pd.Series([.1,2.],dtype=dtype),'y':pd.Series([np.nan,2.5],dtype=dtype)})
    a=f.to_numpy(dtype=str,na_value=None,copy=True)
    print('consolidated-none',dtype,str(a.dtype),a.tolist())
    a[0,0]='abcdefghijklmnopqrstuvwx'
    print('write-consolidated',dtype,a[0,0])
