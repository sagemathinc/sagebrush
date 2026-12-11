# Every golden row is independently checked against pandas or the stacked base.
# Unknown derived layouts deliberately retain base behavior, including named refusals.
import json
import io
import pandas as pd
import numpy as np

def frame(kind):
    if kind=='int64':return pd.DataFrame({'x':[1,2,3],'y':[3,4,5]})
    if kind=='bool':return pd.DataFrame({'x':[True,False,True],'y':[False,True,True]})
    dtype='float32' if kind in ('float32','separate32','all-missing32') else 'float64'
    x=pd.Series([.1,2.,np.nan],dtype=dtype);y=pd.Series([.3,np.nan,4.5],dtype=dtype)
    if kind=='all-missing32':y=pd.Series([np.nan,np.nan,np.nan],dtype=dtype)
    f=pd.DataFrame({'x':x,'y':y})
    if kind=='separate32':
        f=pd.DataFrame({'x':x});f['y']=y
    return f

def replace(f):
    f['x']=f['x']
    return f

def dropped_copy_write(f):
    f.copy(deep=False)
    f.iloc[0,0]=f.iloc[0,0]
    return f

def view_write(f,keep):
    if keep:v=f.iloc[:]
    else:f.iloc[:]
    f.iloc[0,0]=f.iloc[0,0]
    return f

def discarded_slice(f,loc=False):
    if loc:f.loc[:]
    else:f.iloc[:]
    return f

ops=[('identity',lambda f:f),('iloc-slice',lambda f:f.iloc[:]),('loc-slice',lambda f:f.loc[:]),('discard-iloc',discarded_slice),('discard-loc',lambda f:discarded_slice(f,True)),('add',lambda f:f+f),('mul',lambda f:f*1),('abs',lambda f:f.abs()),('transpose',lambda f:f.T.T),('concat',lambda f:pd.concat([f,f])),('reset',lambda f:f.reset_index(drop=True)),('rename',lambda f:f.rename(columns={'x':'a'})),('fillna',lambda f:f.fillna(0)),('drop',lambda f:f.drop(index=[])),('head',lambda f:f.head(2)),('tail',lambda f:f.tail(2)),('iloc-list',lambda f:f.iloc[[0,1]]),('loc-mask',lambda f:f.loc[[True,True,False]]),('take',lambda f:f.take([0,1])),('column-list',lambda f:f[['x','y']]),('replace',replace),('deep',lambda f:f.copy()),('shallow',lambda f:f.copy(deep=False)),('copy-false',lambda f:pd.DataFrame({'x':f['x'],'y':f['y']},copy=False)),('describe',lambda f:f.describe()),('set-index',lambda f:f.set_index('x')),('csv',lambda f:pd.read_csv(io.StringIO('x,y\n.1,.3\n2,\n,4.5\n'),dtype='float32')),('groupby',lambda f:pd.DataFrame({'k':[0,0,1],'x':f['x'],'y':f['y']}).groupby('k').sum()),('drop-copy-write',dropped_copy_write),('live-view-write',lambda f:view_write(f,True)),('discard-view-write',lambda f:view_write(f,False)),('ctor-after-view-write',lambda f:pd.DataFrame(view_write(f,True))),('shallow-after-view-write',lambda f:view_write(f,True).copy(deep=False)),('astype-after-view-write',lambda f:view_write(f,True).astype('float32'))]
for kind in ('int64','bool','float32','float64','separate32','all-missing32'):
    for opname,op in ops:
        for fillname,fill in [('true',True),('false',False),('omitted',None),('none',None),('float',3.5),('text','missing'),('bytes',b'fill'),('np32',np.float32(3.5)),('list',[7]),('zero-d',np.array(.1,dtype=np.float32))]:
            for copy in (False,True):
                tag=kind+'/'+opname+'/'+fillname+'/'+str(copy)
                try:
                    f=op(frame(kind))
                    a=f.to_numpy(dtype=str,copy=copy) if fillname=='omitted' else f.to_numpy(dtype=str,na_value=fill,copy=copy)
                    vals=a.tolist();writable=bool(a.flags.writeable);written=None
                    if a.size and writable:
                        a[0,0]='abcdefghijklmnopqrstuvwx'
                        written=str(a[0,0])
                    print(json.dumps([tag,'ok',str(a.dtype),list(a.shape),writable,vals,written]))
                except Exception as e:
                    print(json.dumps([tag,type(e).__name__]))

# These all-missing/None calls retain the exact base's named refusal on unknown layouts.
f=pd.DataFrame({'x':[.1],'y':[np.nan]},dtype='float32')
for name,g in [('iloc-list',f.iloc[[0]]),('drop',f.drop(index=[])),('transpose',f.T.T)]:
    try:
        a=g.to_numpy(dtype=str,na_value=None,copy=True)
        print(json.dumps(['extra/'+name,'ok',str(a.dtype),a.tolist()]))
    except Exception as e:
        print(json.dumps(['extra/'+name,type(e).__name__]))
f['z']=pd.Series([.5],dtype='float32')
try:
    a=f.loc[:,'x':'y'].to_numpy(dtype=str,na_value=None,copy=True)
    print(json.dumps(['extra/original-block','ok',str(a.dtype),a.tolist()]))
except Exception as e:
    print(json.dumps(['extra/original-block',type(e).__name__]))

# Numeric categorical neighbors retain base common-dtype conversion; NumPy scalar/sequence fills stay refused where unsupported.
for tag,f,fill in [('category-int',pd.DataFrame({'x':[np.nan,1.],'y':pd.Categorical([1,None])}),0),('separate-list',pd.DataFrame({'x':[np.nan],'y':[1.]},copy=False),[7]),('separate-zero-d',pd.DataFrame({'x':[np.nan],'y':[1.]},copy=False),np.array(.1,dtype=np.float32))]:
    try:
        a=f.to_numpy(dtype=str,na_value=fill,copy=True)
        print(json.dumps(['extra/'+tag,'ok',str(a.dtype),a.tolist()]))
    except Exception as e:
        print(json.dumps(['extra/'+tag,type(e).__name__]))

# Final-round all-missing Boolean fill: both returned and discarded slices, then capacity writes.
for opname,op in [('iloc-slice',lambda f:f.iloc[:]),('loc-slice',lambda f:f.loc[:]),('discard-iloc',discarded_slice),('discard-loc',lambda f:discarded_slice(f,True))]:
    for copy in (False,True):
        f=pd.DataFrame({'x':[.1,2.],'y':[np.nan,np.nan]},dtype='float32')
        a=op(f).to_numpy(dtype=str,na_value=True,copy=copy)
        vals=a.tolist();writable=bool(a.flags.writeable)
        a[0,0]='abcdefghijklmnopqrstuvwx'
        print(json.dumps(['final/'+opname+'/'+str(copy),'ok',str(a.dtype),list(a.shape),writable,vals,str(a[0,0])]))
