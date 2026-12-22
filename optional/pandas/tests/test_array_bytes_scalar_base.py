# NumPy byte and object scalar arrays lose their dtype distinction in this runtime.
# Retain the base's named refusal rather than returning wrong byte content or Unicode capacity.
import pandas as pd
import numpy as np
for kind in ('default','object'):
    for value in (b'',b'xy',b'xy\x00',b'\xff'):
        for copy in (False,True):
            fill=np.array(value) if kind=='default' else np.array(value,dtype=object)
            f=pd.DataFrame({'a':pd.Series([np.nan],dtype='float32'),'b':pd.Series([np.nan],dtype='float64')})
            try:
                a=f.to_numpy(dtype=str,na_value=[fill,fill],copy=copy)
                print(kind,repr(value),copy,str(a.dtype),a.shape,a.tolist())
            except Exception as e:
                print(kind,repr(value),copy,type(e).__name__,(str(e).startswith('pandas.DataFrame.to_numpy(') or "sagebrush's numpy" in str(e)),bool(np.isnan(f.iloc[0,0])),bool(np.isnan(f.iloc[0,1])))
