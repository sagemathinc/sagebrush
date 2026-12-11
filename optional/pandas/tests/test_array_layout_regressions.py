import pandas as pd
import numpy as np

def emit(tag,f,fill=False):
    try:
        a=f.to_numpy(dtype=str,na_value=None) if fill else f.to_numpy(dtype=str)
        print(tag,str(a.dtype),a.shape,a.flags.writeable,a.tolist())
    except Exception as e:
        print(tag,type(e).__name__)
f=pd.DataFrame({'x':[.1],'y':[np.nan]},dtype='float32')
for tag,g in [('iloc-list',f.iloc[[0]]),('column-list',f[['x','y']]),('drop',f.drop(index=[])),('transpose',f.T.T)]:
    emit(tag,g)
    if tag=='column-list':emit(tag+'-none',g,True)
f['z']=pd.Series([.5],dtype='float32')
emit('original-block',f.loc[:,'x':'y'])
f=pd.DataFrame({'x':pd.Series([.1,2.],dtype='float32'),'y':pd.Series([np.nan,2.5],dtype='float32')});f['z']=[.5,.6]
emit('original-block-none',f.loc[:,'x':'y'],True)
for typ in ('float32','float64'):
    for kind in ('kept-empty','discarded-full'):
        g=pd.DataFrame({'x':pd.Series([1.,2.],dtype=typ),'y':pd.Series([3.,4.],dtype=typ)})
        if kind=='kept-empty':v=g.iloc[:,:0]
        else:g.iloc[:]
        g.iloc[0,0]=.25
        print('sharing',typ,kind,g.corr(method=lambda x,y:float(x.flags.writeable)).iloc[0,1])
        emit('after-write',g)
a=pd.DataFrame({'x':[1.,np.nan],'y':pd.Categorical([2.5,None])}).to_numpy(dtype=str,na_value=3.)
# Numeric values must fill; Unicode capacity retains the base's wider representation.
print('categorical-neighbor',a.tolist())
a=pd.DataFrame({'x':[np.nan],'y':['s']}).to_numpy(dtype=str,na_value='missing')
print('text-neighbor',str(a.dtype),a.tolist())
a=pd.DataFrame({'x':[np.nan,np.nan],'y':pd.Categorical(['s',None])}).to_numpy(dtype=str,na_value='missing')
print('text-category-neighbor',str(a.dtype),a.tolist())
for typ in ('int64','float32','float64','bool'):
    g=pd.DataFrame({'x':pd.Series([1],dtype=typ)})
    emit('zero-cols-'+typ,g.iloc[:,:0]);emit('zero-both-'+typ,g.iloc[:0,:0])
for fill in (pd.Timestamp('2000-01-01'),pd.NaT):
    g=pd.DataFrame({'x':[np.nan],'y':[1.]},copy=False)
    try:
        a=g.to_numpy(dtype=str,na_value=fill)
        print('timestamp-fill',str(a.dtype),a.tolist())
    except Exception as e:
        print('timestamp-fill',type(e).__name__)
