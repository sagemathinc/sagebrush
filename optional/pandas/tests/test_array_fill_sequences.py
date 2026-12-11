import pandas as pd
import numpy as np

for kind in ('all-missing','one-missing','two-rows','staggered'):
    for tag,fill in [('empty-bytes',b''),('empty-str',''),('bytes-x',b'x'),('list2',[1,2]),('array2',np.array([1,2])),('list1',[7]),('array0',np.array(3.5)),('array32',np.array(.1,dtype='float32')),('tuple2',(1,2)),('range1',range(7,8)),('array-floats',np.array([.1,2.5],dtype='float32')),('listnested',[[1,2]]),('arraynested',np.array([[1,2]])),('empty-list',[])]:
        for copy in (False,True):
            if kind=='all-missing':f=pd.DataFrame({'x':pd.Series([np.nan],dtype='float32'),'y':[np.nan]})
            elif kind=='one-missing':f=pd.DataFrame({'i':[1],'f':[np.nan]})
            elif kind=='two-rows':f=pd.DataFrame({'x':pd.Series([np.nan,np.nan],dtype='float32'),'y':[np.nan,np.nan]})
            else:f=pd.DataFrame({'x':pd.Series([np.nan,1.],dtype='float32'),'y':[2.5,np.nan]})
            try:
                a=f.to_numpy(dtype=str,na_value=fill,copy=copy)
                before=a.tolist();a[0,0]='ABCD'
                print(kind,tag,copy,str(a.dtype),a.shape,before,a[0,0],bool(a.flags.writeable))
            except Exception as e:
                print(kind,tag,copy,type(e).__name__,str(e))
