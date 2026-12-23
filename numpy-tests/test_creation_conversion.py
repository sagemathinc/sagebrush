# Where a creation call meets a value it must convert, or data deeper than ndmax=
import numpy as np, warnings
warnings.simplefilter("ignore")
from fractions import Fraction as F
from collections import deque
def t(n,f):
    try: r=repr(f())
    except Exception as e: r=type(e).__name__
    print(n,r)
t(1,lambda:np.arange(np.array(-1),2,dtype='u1').tolist())
t('1b',lambda:np.arange(np.array(300),302,dtype='u1').tolist())
t('1c',lambda:np.arange(np.array(-1.0),2,dtype='u1').tolist())
t('1d',lambda:np.arange(np.int64(-1),2,dtype='u1').tolist())
t('1e',lambda:np.arange(0,2,np.array(300),dtype='u1').tolist())
t('1f',lambda:np.arange(0,900,np.array(300),dtype='u1').tolist())
t('1g',lambda:np.arange(np.array(-1),900,np.int64(300),dtype='u1').tolist())
t('1h',lambda:np.arange(np.array(-1),900,np.array(300),dtype='u1').tolist())
def f2(m,v=[[1],[2]]):
    a=np.empty(2,object); a[m]=v; return a.tolist()
t(2,lambda:f2([np.bool_(True)]*2)); t('2b',lambda:f2([True,True])); t('2c',lambda:f2([np.bool_(True),True])); t('2d',lambda:f2([[np.True_,np.False_]]))
t('2e',lambda:f2((np.bool_(True),))); t('2f',lambda:f2(([np.True_,True],)))
t('11a',lambda:f2([False,1])); t('11b',lambda:f2([0,True])); t('11c',lambda:f2([np.False_,1])); t('11d',lambda:f2([False,np.int64(1)]));t('11e',lambda:f2(([False,1],)))
t(3,lambda:np.vectorize(str,otypes=[float],signature='()->()')([1,2]).tolist())
t('3b',lambda:np.vectorize(str,otypes=[int],signature='()->()')([1,2]).tolist())
t('3c',lambda:np.vectorize(str,otypes=[complex],signature='()->()')([1,2]).tolist())
t('3d',lambda:np.vectorize(str,otypes=['f'],signature='(n)->(n)')([1,2]))
t('3e',lambda:np.vectorize(lambda x:'a',otypes=[float],signature='()->()')([1,2]))
t(4,lambda:np.vectorize(lambda x:1j,otypes=[float],signature='()->()')([1]).tolist())
t('4b',lambda:np.vectorize(lambda x:np.complex128(1j),otypes=[float],signature='()->()')([1]).tolist())
t('4c',lambda:np.vectorize(lambda x:np.array(1j),otypes=[float],signature='()->()')([1]).tolist())
t('4d',lambda:np.vectorize(lambda x:1j,otypes=[int],signature='()->()')([1]).tolist())
t('4e',lambda:np.vectorize(lambda x:x*1j,otypes=[float],signature='(n)->(n)')([1]).tolist())
def f5(x,**k):
    a=np.array(x,object,**k); return a.shape,type(a.flat[0]).__name__,a.tolist()
x=deque([[1,2],[3,4]])
def g5():
    a=np.array(x,object,ndmax=1); return type(a[0]).__name__,a[0] is x[0]
t(5,g5); t('5b',lambda:f5(deque([[1],[2,3]]),ndmax=1)); t('5c',lambda:f5(deque([deque([1]),deque([2,3])]),ndmax=1))
t('5d',lambda:f5([deque([[1],[2,3]])],ndmax=2))
t('5g',lambda:f5([np.zeros((2,2))],ndmax=1));t('5h',lambda:f5(deque([[1,2],[3,4]]),ndmax=0))
t('5i',lambda:f5([np.zeros((2,2)),np.zeros((2,2))],ndmax=1));t('5j',lambda:f5(memoryview(b'ab'),ndmax=0))
for i,(o,k) in enumerate([(np.zeros((2,3)),dict(dtype=object,ndmax=1)),(np.zeros((2,3)),dict(ndmax=1)),(np.zeros((2,3)),dict(ndmax=2)),([np.zeros((0,3))],dict(ndmax=2)),([np.zeros((0,3))],dict(ndmax=1)),([[],[]],dict(ndmax=1)),([[],[]],dict(ndmax=1,dtype=object)),([np.zeros((3,2))],dict(ndmax=2)),(np.float64(1),dict(ndmax=0)),(np.zeros(3),dict(ndmax=0)),(np.zeros(3),dict(ndmax=0,dtype=object)),(np.zeros(()),dict(ndmax=0)),([1],dict(ndmax=64.0)),([1],dict(ndmax=1.0)),([1],dict(ndmax=np.int64(1))),([1],dict(ndmax=True)),([1],dict(ndmax=np.float64(64))),([1],dict(ndmax=None)),([1],dict(ndmax='1')),([1],dict(ndmax=65)),([1],dict(ndmax=F(64)))]):
    t('6.%d'%i,lambda:(lambda a:(a.shape,a.dtype,a.tolist()))(np.array(o,**k)))
class Ar:
    def __init__(s,v): s.v=v
    def __array__(s,dtype=None,copy=None): return np.array(s.v,dtype)
for i,(o,k) in enumerate([(Ar([[1,2]]),dict(ndmax=1)),(Ar([[1,2]]),dict(ndmax=1,dtype=object)),([Ar([[1,2]])],dict(ndmax=1)),([Ar([[1,2]])],dict(ndmax=1,dtype=object)),([Ar([[1,2]])],dict(ndmax=2))]):
    t('6A.%d'%i,lambda:(lambda a:(a.shape,a.dtype,str(type(a.flat[0]).__name__)))(np.array(o,**k)))
def f7(mk):
    it=iter(range(1,100))
    s=type('S',(),{'__len__':lambda self:1,'__getitem__':lambda self,i: [next(it)][i] if i==0 else [][i]})()
    return mk(s)
t(7,lambda:f7(lambda s:np.array([s,s]).tolist())); t('7b',lambda:f7(lambda s:np.array([s,s],object).tolist()));t('7c',lambda:f7(lambda s:np.array([[s],[s]]).tolist()))
class N8:
    def __array__(self,dtype=None,copy=None):
        if dtype is not None: raise NotImplementedError('dtype unsupported')
        return np.array([1,2])
t(8,lambda:np.array([N8()],object)); t('8b',lambda:np.array([N8()])); t('8c',lambda:np.array(N8(),object)); t('8d',lambda:np.array(N8(),float)); t('8e',lambda:np.array([N8()],float))
def f8():
    a=np.empty(2,object); a[:]=N8(); return a
t('8f',f8)
for d in ('i1','u1','i2','u4','i8','u8','?','f','d'):
    for v in (np.complex64(300+1j),np.complex128(300+1j),300+1j,np.complex64(-1),np.complex64(complex('nan')),np.complex64(3e9)):
        if (d,v)==('u8',np.complex64(-1)): continue
        t(('9',d,v),lambda:np.array([v],d).tolist())
def f9(v,d):
    a=np.zeros(2,d); a[0]=v; return a.tolist()
t('9s',lambda:f9(np.complex64(300+1j),'i1')); t('9t',lambda:np.array(np.complex64(300+1j),'i1').tolist())
for s in (np.float32(-1),F(-1),np.float64(-1),-1.0,np.float32(300.5),F(601,2),np.array(-1,'f'),True,np.True_,np.uint8(3)):
    for d in ('u1','i1','f'):
        t(('10',repr(s),d),lambda:np.arange(s,s+3 if not isinstance(s,(bool,np.bool_)) else 2,dtype=d).tolist())
t('10x',lambda:np.arange(np.float32(-1),2,dtype='u1').tolist()); t('10y',lambda:np.arange(F(-1),2,dtype='u1').tolist()); t('10z',lambda:np.arange(0,F(900),F(300),dtype='u1').tolist()); t('10w',lambda:np.arange(0,900,np.float32(300),dtype='u1').tolist());t('10v',lambda:np.arange(-1.0,2,dtype='u1').tolist())
class A12:
    def __array__(self,dtype=None,copy=None): return np.array([1,2.5],dtype)
tn=lambda x:type(x).__name__
t(12,lambda:np.vectorize(tn,otypes='O')(A12()).tolist()); t('12b',lambda:np.vectorize(tn)(A12()).tolist()); t('12c',lambda:np.vectorize(tn,otypes='O',signature='()->()')(A12()).tolist()); t('12d',lambda:np.vectorize(tn,otypes='O')(N8()).tolist())
class I:
    __int__=lambda s:7
    __float__=lambda s:2.25
class C:
    __complex__=lambda s:2+3j
def fd(v,d,w=False,s=(2,2)):
    a=np.zeros(s,d); np.fill_diagonal(a,v,w); return a.tolist()
for d in ('i1','i8','u8','d','f','D','?','O','U3'):
    for v in (F(300),I(),300,-1,2.7,'7',1+2j,None,[1,2],[300],np.int64(300),np.float32(2.5),(),True):
        if d=='O' and isinstance(v,(I,)): continue
        t(('13',d,type(v).__name__,v if not isinstance(v,I) else ''),lambda:fd(v,d))
for d in ('D','F','d','i8'): t(('14',d),lambda:fd(C(),d))
import array
t(15,lambda:np.asarray(array.array('u','x\x00'),object).tolist()); t('15b',lambda:np.asarray(array.array('u','x\x00')).tolist()); t('15c',lambda:np.asarray(array.array('u','\x00x'),object).tolist()); t('15d',lambda:np.array([array.array('u','x\x00')],object).tolist())
# neighbours: item assignment and flat
class Fl:
    __float__=lambda s:2.25
for d in ('i1','i8','d','F','?'):
    for v in (F(300),I(),C(),Fl()):
        def fi():
            a=np.zeros(3,d); a[0]=v; return a.tolist()
        def fs():
            a=np.zeros(3,d); a[:]=v; return a.tolist()
        def ff():
            a=np.zeros(3,d); a.flat[:]=v; return a.tolist()
        def fl():
            a=np.zeros(3,d); a.fill(v); return a.tolist()
        for n,g in (('item',fi),('slice',fs),('flat',ff),('fill',fl),('array',lambda:np.array([v],d).tolist()),('full',lambda:np.full(2,v,d).tolist())):
            t(('N',d,type(v).__name__,n),g)
