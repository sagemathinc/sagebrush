import pandas as pd
import numpy as np
import io
for text in ('x\n1\n','x\nNA\n','x,x\n1,2\n','x,x\nNA,NA\n','x,x\n1,NA\n'):
    for dt in ({0:'object'}, {'x':'object'}, {'x.1':'object'}, {'x':'float'}):
        f = pd.read_csv(io.StringIO(text), dtype=dt)
        print(repr(text), dt, [str(x) for x in f.dtypes.tolist()], [f[x].tolist() for x in f.columns])
for labels in (pd.Series(['x'],dtype=object), pd.Series(['x']), pd.Index(['x'],dtype=object), ['x']):
    q = pd.qcut([0],1,labels=labels)
    print('labels',str(q.categories.dtype),q.tolist())
