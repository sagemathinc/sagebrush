import pandas as pd
import numpy as np

# Numeric blocks retain NumPy's Unicode capacity, which also governs later assignment.
for dtype, values in [('int8',[-4,1]),('int32',[-4,1]),('int64',[-4,1]),('float32',[.1,np.nan]),('float64',[.1,np.nan]),('bool',[True,False])]:
    f = pd.DataFrame({'x':pd.Series(values).astype(dtype)})
    for target in (str,'str'):
        a = f.to_numpy(dtype=target,na_value='missing',copy=True)
        print('width',dtype,target is str,str(a.dtype),a.tolist())
        a[0,0] = '1234567890123456789'
        print('assignment',dtype,a[0,0])
# Mixed blocks expose float32 Python scalar precision, with and without an explicit fill.
for dtype in ('int32','int64','float64','bool'):
    f = pd.DataFrame({'x':pd.Series([1,0]).astype(dtype),'y':pd.Series([.1,np.nan],dtype='float32')})
    for fill in (None,3.5,'missing'):
        a = f.to_numpy(dtype=str) if fill is None else f.to_numpy(dtype=str,na_value=fill)
        print('mixed',dtype,fill,str(a.dtype),a.tolist())
