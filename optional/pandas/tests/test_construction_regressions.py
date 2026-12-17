import pandas as pd

def show(name, fn):
    try:
        print(name, fn())
    except Exception as e:
        print(name, type(e).__name__, str(e))

def categorical(values, index=None, frame=False):
    s = pd.Series(values, dtype='category')
    out = pd.DataFrame({'c':s}, index=index, dtype=bool)['c'] if frame else (s.astype(bool) if index is None else pd.Series(s, index=index, dtype=bool))
    return str(out.dtype), out.tolist()
for vals in ([], [None], [None,None], [False,None], [1,None]):
    show('bool-cast '+str(vals), lambda: categorical(vals))
    for idx in (['x'],[0,1]):
        for frame in (False,True):
            show('bool-align '+str((vals,idx,frame)),lambda:categorical(vals,idx,frame))

def append(index, label):
    s = pd.Series([1]*len(index), index=index, dtype=int)
    s.loc[label] = 9
    return type(s.index).__name__, str(s.index.dtype), s.index.name, [str(v) for v in s.index.tolist()], s.tolist()
for lab in ('', '  ', 'NaT', '2000-01-02', 'other'):
    show('date '+repr(lab),lambda:append(pd.DatetimeIndex(['2000-01-01'],name='time'),lab))
show('empty-datetime-NaT',lambda:append(pd.DatetimeIndex([],dtype='datetime64[us]',name='time'),'NaT'))
show('large-range-string',lambda:append(pd.RangeIndex(2**53+1,2**53+2,name='large'),'x'))

def apply_shape(columns, by_range):
    f=pd.DataFrame(columns=columns)
    out=f.apply(lambda r:r if (isinstance(r.index,pd.RangeIndex) if by_range else r.index.name=='cols') else 0,axis=1)
    return type(out).__name__,out.shape
show('range-shape',lambda:apply_shape(pd.RangeIndex(1),True))
show('named-shape',lambda:apply_shape(pd.Index(['x'],name='cols'),False))

def inference_value():
    f=pd.DataFrame(index=['a','b']);f.columns.name='cols'
    return f.apply(lambda r:int(r.index.name=='cols'),axis=1).tolist()
show('inference-value',inference_value)

def calls(axis):
    seen=[]
    f=pd.DataFrame(columns=['x']) if axis==0 else pd.DataFrame(index=['a','b'])
    out=f.apply(lambda r:seen.append(len(r)) or len(seen),axis=axis)
    return seen,out.tolist()
show('column-calls',lambda:calls(0))
show('row-calls',lambda:calls(1))

# (a Series enlarged at a missing label of a DatetimeIndex, then set through a mask: the aligned values keep that label)
def masked_after_enlarging(lab):
    s=pd.Series([1.0],index=pd.DatetimeIndex(['2024-01-01']))
    s.loc[lab]=-9.0
    m=s<0
    s[m]=-s[m]
    return [str(v) for v in s.index.tolist()],s.tolist()
for lab in ('NaT', ''):
    show('masked-after-enlarging '+repr(lab),lambda:masked_after_enlarging(lab))
