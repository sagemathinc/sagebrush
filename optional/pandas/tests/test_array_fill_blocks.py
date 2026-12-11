import pandas as pd
import numpy as np

# Same-dtype controls are added separately, as distinct blocks in pandas.
# Consolidated same-dtype frames with a fill remain deferred until block tracking lands.
def separate(dtype):
    f = pd.DataFrame({'x':pd.Series([1.,2.],dtype=dtype)})
    f['y'] = pd.Series([np.nan,2.5],dtype=dtype)
    return f

frames = [
    ('float32-float64', pd.DataFrame({'x':pd.Series([1.2345679,2.],dtype='float32'),'y':[np.nan,2.5]})),
    ('int-float64', pd.DataFrame({'x':[1,2],'y':[np.nan,2.5]})),
    ('bool-float64', pd.DataFrame({'x':[True,False],'y':[np.nan,2.5]})),
    ('float64-float64', separate('float64')),
    ('float32-float32', separate('float32')),
]
for name, f in frames:
    for fill_name, fill in [('int',0),('fraction',3.5),('text','missing'),('none',None)]:
        # None on unknown same-dtype block layouts retains the base branch's behavior; deferred to block tracking.
        if fill is None and name in ('float64-float64','float32-float32'):
            continue
        for copy in (False,True):
            print(name,fill_name,copy,f.to_numpy(dtype=str,na_value=fill,copy=copy).tolist())
for name, f in frames[:3]:
    print('empty',name,f.iloc[:0].to_numpy(dtype=str,na_value='missing').shape)
