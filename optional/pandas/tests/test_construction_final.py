import pandas as pd
import numpy as np

def show(name, fn):
    try:
        print(name, fn())
    except Exception as e:
        print(name,type(e).__name__,str(e))

def columns(key, assign):
    f=pd.DataFrame(index=[0],columns=pd.RangeIndex(2))
    if assign:
        f[key]=9
        return f.shape,f.columns.tolist(),[f[c].tolist() for c in f.columns]
    return f[key].tolist()
for key in (0.,-0.,1.,1.5,np.int64(1),np.float32(1),np.float64(1)):
    for assign in (False,True):
        show('column '+str((str(key),type(key).__name__,assign)),lambda:columns(key,assign))

def large(key):
    s=pd.Series([7],index=pd.RangeIndex(2**53,2**53+1))
    return s.loc[key]
show('large-range-float',lambda:large(float(2**53)))

def date(label, empty):
    idx=pd.DatetimeIndex([] if empty else ['2000-01-01'],dtype='datetime64[us]')
    s=pd.Series([1]*len(idx),index=idx,dtype=int)
    s.loc[label]=9
    return type(s.index).__name__,str(s.index.dtype),[str(x) for x in s.index.tolist()],s.tolist()
for label in ('NaT',' NaT ','\tNaT','NaT\n','', '  ', ' 2000-01-02 ', 'nat', 'NAT'):
    for empty in (False,True):
        show('date '+repr((label,empty)),lambda:date(label,empty))
