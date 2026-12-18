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

# (masked assignment from a Series with a NaT label: a None or NaN target label takes no value from it,
# nor from a replacement's missing label of another kind)
def masked_from_dated():
    dates=['2024-01-01',None]
    s=pd.Series([1.0,-1.0],index=dates)
    r=pd.Series([8.0,9.0],index=pd.to_datetime(dates))
    s[s<0]=r
    return s.tolist()
show('masked-from-dated',masked_from_dated)
def masked_loc_missing(target,source):
    s=pd.Series([1.0,-1.0],index=pd.Index(['a',target],dtype=object))
    r=pd.Series([8.0,9.0],index=pd.Index(['a',source],dtype=object) if source is not pd.NaT else pd.DatetimeIndex(['2024-01-01',source]))
    s.loc[s<0]=r
    return s.tolist()
for target,source in ((None,pd.NaT),(float('nan'),pd.NaT),(None,None),(float('nan'),float('nan'))):
    show('masked-loc-missing '+repr(target)+' from '+repr(source),lambda:masked_loc_missing(target,source))

# (the same alignment through .loc: pandas parses the string labels as dates on the replacement's DatetimeIndex,
# a missing one NaT, so the NaT value fills it; s[mask] = r above doesn't parse them)
def masked_dated(dates,neg,how,reverse):
    s=pd.Series([1.0]*len(dates),index=dates)
    s.iloc[neg]=-1.0
    d=pd.to_datetime(dates)
    v=[8.0+i for i in range(len(dates))]
    r=pd.Series(v[::-1] if reverse else v,index=d[::-1] if reverse else d)
    if how=='loc':
        s.loc[s<0]=r
    else:
        s[s<0]=r
    return s.tolist()
for dates,neg in ((['2024-01-01',None],1),(['2024-01-01',None,'2024-01-03'],1),([None,'2024-01-01','2024-01-03'],0),
                  (['2024-01-01','2024-01-03',None],2),(['2024-01-01','2024-01-03',None],0)):
    for how in ('loc','bracket'):
        for reverse in (False,True):
            show('masked-dated '+how+' '+repr(dates)+' at '+str(neg)+(' reversed' if reverse else ''),
                 lambda:masked_dated(dates,neg,how,reverse))
