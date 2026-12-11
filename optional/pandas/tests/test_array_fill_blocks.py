import pandas as pd
import numpy as np

# Same-dtype multi-column layout behavior is pinned separately against the base, pending block tracking.
frames = [
    ('float32-float64', pd.DataFrame({'x':pd.Series([1.2345679,2.],dtype='float32'),'y':[np.nan,2.5]})),
    ('int-float64', pd.DataFrame({'x':[1,2],'y':[np.nan,2.5]})),
    ('bool-float64', pd.DataFrame({'x':[True,False],'y':[np.nan,2.5]})),
    ('single-float64', pd.DataFrame({'y':pd.Series([np.nan,2.5],dtype='float64')})),
    ('single-float32', pd.DataFrame({'y':pd.Series([np.nan,2.5],dtype='float32')})),
]
for name, f in frames:
    for fill_name, fill in [('int',0),('fraction',3.5),('text','missing'),('none',None)]:
        for copy in (False,True):
            print(name,fill_name,copy,f.to_numpy(dtype=str,na_value=fill,copy=copy).tolist())
for name, f in frames[:3]:
    print('empty',name,f.iloc[:0].to_numpy(dtype=str,na_value='missing').shape)
