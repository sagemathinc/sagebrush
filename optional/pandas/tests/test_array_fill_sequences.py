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

# Ragged cases pin the catchable error class; their diagnostic wording is not a parity claim.
f=pd.DataFrame({'a':pd.Series([np.nan],dtype='float32'),'b':pd.Series([np.nan],dtype='float64')})
for tag,fill in [('ragged-list',[[1],[2,3]]),('ragged-reversed',[[1,2],[3]]),('ragged-tuple',((1,),(2,3))),('ragged-deep',[[[1]],[[2,3]]]),('zero-d-list',[np.array(3.5),np.array(2.5)]),('zero-d-tuple',(np.array(3.5),np.array(2.5))),('zero-d-32',[np.array(.1,dtype='float32'),np.array(2.5,dtype='float32')]),('zero-d-mixed',[np.array(3.5),2.5]),('array-elements',[np.array([1]),np.array([2])]),('cube',[[[1,2]]]),('empty-nested',[[],[]])]:
    for copy in (False,True):
        try:
            a=f.to_numpy(dtype=str,na_value=fill,copy=copy)
            before=a.tolist();a[0,0]='ABCD'
            print(tag,copy,str(a.dtype),a.shape,before,a[0,0])
        except Exception as e:
            print(tag,copy,type(e).__name__)

# Direct scalar bytes arrays are unwrapped before assignment, unlike unsupported bytes-array elements.
for value in (b'',b'xy',b'\xff'):
    for copy in (False,True):
        f=pd.DataFrame({'a':pd.Series([np.nan],dtype='float32'),'b':pd.Series([np.nan],dtype='float64')})
        try:
            a=f.to_numpy(dtype=str,na_value=np.array(value),copy=copy)
            before=a.tolist();a[0,0]='ABCD'
            print('scalar-bytes',repr(value),copy,str(a.dtype),a.shape,before,a[0,0])
        except Exception as e:
            print('scalar-bytes',repr(value),copy,type(e).__name__)

# Other zero-dimensional element compositions retain their scalar text.
for tag,value in [('str','xy'),('bool',True),('complex',1+2j),('none',None)]:
    for copy in (False,True):
        f=pd.DataFrame({'a':pd.Series([np.nan],dtype='float32'),'b':pd.Series([np.nan],dtype='float64')})
        try:
            fill=np.array(value)
            a=f.to_numpy(dtype=str,na_value=[fill,fill],copy=copy)
            before=a.tolist();a[0,0]='ABCD'
            print('element',tag,copy,str(a.dtype),a.shape,before,a[0,0])
        except Exception as e:
            print('element',tag,copy,type(e).__name__)

# Asymmetric masks distinguish column-major assignment from row-major placement.
for kind in ('all-missing-two-rows','crossed','three-columns'):
    for form in ('list','tuple','array','range'):
        for copy in (False,True):
            if kind=='all-missing-two-rows':
                f=pd.DataFrame({'x':pd.Series([np.nan,np.nan],dtype='float32'),'y':[np.nan,np.nan]});size=4
            elif kind=='crossed':
                f=pd.DataFrame({'x':pd.Series([1.,np.nan],dtype='float32'),'y':[np.nan,2.5]});size=2
            else:
                f=pd.DataFrame({'x':pd.Series([np.nan,1.,np.nan],dtype='float32'),'y':[2.,np.nan,np.nan],'z':[np.nan,np.nan,3.]});size=6
            values=['A','B','C','D','E','F'][:size]
            fill=values if form=='list' else tuple(values) if form=='tuple' else np.array(values) if form=='array' else range(size)
            a=f.to_numpy(dtype=str,na_value=fill,copy=copy)
            before=a.tolist();a[0,0]='ABCD'
            print('order',kind,form,copy,str(a.dtype),a.shape,before,a[0,0])

# Codex round-one compositions and dimensionality witnesses.
for tag,fill in [('nested-ranges',[range(2),range(2)]),('scalar-array-singleton',[np.array(1)]),('mixed-ragged',[1,[2]])]:
    for copy in (False,True):
        f=pd.DataFrame({'x':pd.Series([np.nan],dtype='float32'),'y':[np.nan]})
        try:
            a=f.to_numpy(dtype=str,na_value=fill,copy=copy)
            print('codex',tag,copy,str(a.dtype),a.shape,a.tolist())
        except Exception as e:
            print('codex',tag,copy,type(e).__name__)
for tag,value in [('zero-d',np.array(1)),('one-d',np.array([1,2])),('list',[1,2])]:
    for copy in (False,True):
        f=pd.DataFrame({'x':pd.Series([np.nan],dtype='float32'),'y':[np.nan]})
        fill=np.empty((),dtype=object);fill[()]=value
        try:
            a=f.to_numpy(dtype=str,na_value=fill,copy=copy)
            before=a.tolist();a[0,0]='ABCD'
            print('object-scalar',tag,copy,str(a.dtype),a.shape,before,a[0,0])
        except Exception as e:
            print('object-scalar',tag,copy,type(e).__name__)
