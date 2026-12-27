# One value stored into an array, by index, np.array, np.full, fill and np.vectorize: text, complex numbers,
# objects with __int__ or __complex__, NumPy scalars, arrays without dimensions
import numpy as np, warnings
from fractions import Fraction as F
def t(n,f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try: r=repr(f())
        except Exception as e: r=type(e).__name__
    print(n,r,[x.category.__name__ for x in w])
def s(d,i,v,sh=(2,)):
    a=np.zeros(sh,d); a[i]=v; return a.tolist()
class C:
    __complex__=lambda s:2+3j
class I:
    __int__=lambda s:300
    __float__=lambda s:2.25
vals=['1','x',1j,np.complex128(1j),np.complex64(300+1j),np.complex128(complex('nan')),np.float32(300),np.array(1j),np.array(300+1j),np.array('1'),np.str_('1'),b'1',b'x',None,[1],['1'],['1',2],['1','2','3'],[1j],[1,1j],[np.complex64(300+1j)],[np.complex128(1j),2],np.array([1j]),np.array(['1']),(),[],300,-1,2.5,'1.5','1j',' 7 ','',np.array(2.5),np.array(300),True,'True',F(300),[F(300)],C(),[C()],I(),[I()],[np.array(300)],[np.array(1j)]]
for d in ('d','f','i8','i1','u1','D','?'):
    for i in (0,(0,),slice(None),Ellipsis,[0],[True,False],[0,1],-1):
        for v in vals:
            n=type(v).__name__+(repr(v) if ' at 0x' not in repr(v) else '')
            t((d,i,n),lambda:s(d,i,v))
    for v in vals:
        n=type(v).__name__+(repr(v) if ' at 0x' not in repr(v) else '')
        t((d,'0d',n),lambda:s(d,(),v,()))
        t((d,'2d',n),lambda:s(d,0,v,(2,2)))
        t((d,'array',n),lambda:np.array(v,d).tolist())
        t((d,'full',n),lambda:np.full(2,v,d).tolist())
        def fl():
            a=np.zeros(2,d); a.fill(v); return a.tolist()
        t((d,'fill',n),fl)
        def ft():
            a=np.zeros(2,d); a.flat[0]=v; return a.tolist()
        t((d,'flat0',n),ft)
        t((d,'vec0',n),lambda:np.vectorize(lambda x:v,otypes=[d],signature='()->()')([1,2]).tolist())
        t((d,'vecn',n),lambda:np.vectorize(lambda x:v,otypes=[d],signature='()->(n)')([1,2]).tolist())
        t((d,'vec',n),lambda:np.vectorize(lambda x:v,otypes=[d])([1,2]).tolist())
