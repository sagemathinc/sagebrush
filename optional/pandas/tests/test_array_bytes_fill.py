import pandas as pd
import numpy as np

calls=[]
class Override(bytes):
    def decode(self,*args,**kwargs):
        calls.append('decode')
        return 'wrong'
    def __bytes__(self):
        calls.append('bytes')
        return b'wrong'
    def __str__(self):
        calls.append('str')
        return 'wrong'
class Raising(bytes):
    def decode(self,*args,**kwargs):
        calls.append('raise')
        raise RuntimeError('override must not run')

for kind in ('mixed-full','mixed-empty','mixed-missing','separate-missing'):
    if kind=='separate-missing':
        f=pd.DataFrame({'x':[1.,2.]});f['y']=[np.nan,2.5]
    elif kind=='mixed-missing':
        f=pd.DataFrame({'x':[1.,2.],'y':pd.Series([np.nan,2.5],dtype='float32')})
    else:
        f=pd.DataFrame({'x':[1,2],'y':pd.Series([1.5,2.5],dtype='float32')})
        if kind=='mixed-empty':f=f.iloc[:0]
    for tag,fill in [('plain',b'fill'),('override',Override(b'fill')),('raising',Raising(b'fill')),('nonascii',b'\xff'),('nonascii-override',Override(b'\xff'))]:
        for copy in (False,True):
            calls.clear()
            try:
                a=f.to_numpy(dtype=str,na_value=fill,copy=copy)
                print(kind,tag,copy,str(a.dtype),a.shape,a.tolist(),calls)
            except Exception as e:
                print(kind,tag,copy,type(e).__name__,calls)
