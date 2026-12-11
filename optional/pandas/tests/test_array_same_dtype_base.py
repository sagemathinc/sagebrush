# Pin the base behavior for non-bytes fills, including pandas mismatches and named refusals.
# Bytes retain the earlier pandas-compatible path, pinned in test_array_bytes_fill.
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
