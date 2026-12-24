import pandas as pd
for values in ([1], [1,None], [''], [False]):
    source = pd.Series(values,dtype='category')
    for index in (None, ['missing'], [0,'missing']):
        out = pd.Series(source,index=index,dtype=bool)
        print('category',values,index,str(out.dtype),out.tolist())
for label in ('2000-01-02', '2000-01-01 12:00:00', 'other'):
    s = pd.Series([1],index=pd.DatetimeIndex(['2000-01-01T00:00:00.000000'],name='time'))
    s.loc[label] = 2
    print('date index',label,type(s.index).__name__,str(s.index.dtype),s.index.name,[str(x) for x in s.index.tolist()],s.tolist())
for columns in ([], ['x'], ['x','y']):
    f = pd.DataFrame(columns=columns)
    for axis in (0,1):
        for fn in (lambda s:s if len(s) else 0, lambda s:len(s), lambda s:s):
            out=f.apply(fn,axis=axis)
            print('empty apply',columns,axis,type(out).__name__,out.shape)
