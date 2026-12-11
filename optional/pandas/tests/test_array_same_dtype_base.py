# Pin the base behavior, including pandas mismatches and named refusals.
# Same-dtype block-layout parity is implemented by the dependent block-tracking follow-up.
import pandas as pd
import numpy as np
for dtype in ('float32','float64'):
    for kind in ('consolidated','separate'):
        x=pd.Series([.1,2.],dtype=dtype);y=pd.Series([np.nan,2.5],dtype=dtype)
        f=pd.DataFrame({'x':x,'y':y})
        if kind=='separate':
            f=pd.DataFrame({'x':x});f['y']=y
        for tag,fill in [('none',None),('float',3.5),('int',3),('missing','missing'),('string-number','7'),('np32',np.float32(3.5)),('np64',np.float64(3.5)),('nan',np.nan)]:
            try:
                a=f.to_numpy(dtype=str,na_value=fill,copy=True)
                print(dtype,kind,tag,str(a.dtype),a.tolist())
                a[0,0]='abcdefghijklmnopqrstuvwx'
                print('write',dtype,kind,tag,a[0,0])
            except Exception as e:
                print(dtype,kind,tag,type(e).__name__)

# Bytes are refused by name on the base for both layouts; separate-block parity belongs to the follow-up.
for dtype in ('float32','float64'):
    for kind in ('consolidated','separate'):
        for tag,fill in [('ascii',b'fill'),('invalid-ascii',b'\xff')]:
            for copy in (False,True):
                f=pd.DataFrame({'x':pd.Series([.1,2.],dtype=dtype),'y':pd.Series([np.nan,2.5],dtype=dtype)})
                if kind=='separate':
                    f=pd.DataFrame({'x':pd.Series([1.,2.],dtype=dtype)});f['y']=pd.Series([np.nan,2.5],dtype=dtype)
                try:
                    a=f.to_numpy(dtype=str,na_value=fill,copy=copy)
                    print('bytes',dtype,kind,tag,copy,str(a.dtype),a.tolist())
                except Exception as e:
                    print('bytes',dtype,kind,tag,copy,type(e).__name__,str(e).startswith('pandas.DataFrame.to_numpy('))
