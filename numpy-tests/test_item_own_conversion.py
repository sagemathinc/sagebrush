# Values with conversions of their own, stored one at a time and in lists; np.full, np.pad and np.arange beside them
import numpy as np, warnings
from fractions import Fraction as F
from collections import UserList
def t(n,f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try: r=repr(f())
        except Exception as e: r=type(e).__name__
    print(n,r,[x.category.__name__ for x in w])
def s(a,i,v): a[i]=v; return a.tolist()
class S(str): pass
class CC(complex):
    def __float__(self): return 7.0
class CI(complex):
    def __int__(self): return 8
class X:
    def __complex__(self): return 2+3j
    def __float__(self): return 4.5
class Y:
    def __bool__(self): return False
    def __float__(self): return 1.
class E:
    def __int__(self): raise KeyError("x")
    def __float__(self): return 1.
import enum
class En(enum.StrEnum): A="12"
t('int',lambda:(int(S('12')),int(S(' 0_1 ')),complex(S('1+2j')),float(S('2.5')),int(En.A)))
t('int bad',lambda:int(S('x'))); t('cbad',lambda:complex(S('x')))
class SI(str):
    def __int__(self): return 5
t('si',lambda:int(SI('12')))
for o in (None,[int],[complex],[float],[str]): t(('vec',o),lambda:np.vectorize(int,otypes=o)([S('12'),S('3')])); t(('vecE',o),lambda:np.vectorize(complex,otypes=o)([En.A]))
for v in (CC(1,2),CI(1,2),S('12'),En.A,10**400,-10**400,UserList([1,2]),UserList([1]),UserList([])):
    for d in ('d','f','i8','i1','u1','D','?'):
        t((d,type(v).__name__,0),lambda:s(np.zeros(2,d),0,v))
        if not isinstance(v,UserList): t((d,type(v).__name__,':'),lambda:s(np.zeros(2,d),slice(None),v))
        if not isinstance(v,UserList): t((d,type(v).__name__,'fill'),lambda:(lambda a:(a.fill(v),a.tolist()))(np.zeros(2,d)))
        if isinstance(v,complex): t((d,type(v).__name__,'l'),lambda:s(np.zeros(2,d),slice(None),[v,1])); t((d,type(v).__name__,'arr'),lambda:np.array([v,1],d).tolist())
for v in (X(),Y()):
    for d in ('d','D','?','i1'):
        t((d,type(v).__name__,'n'),lambda:s(np.ones((1,2),d),slice(None),[[v,1]])); t((d,type(v).__name__,'n1'),lambda:s(np.ones(2,d),slice(None),[v,1]))
t('full0',lambda:np.full(0,E(),'i1').tolist()); t('full1',lambda:np.full(1,E(),'i1').tolist()); t('full00',lambda:np.full((2,0),E(),'u8').tolist())
for st in (np.float32(3),np.array(2.5),np.float64(3),3.,np.int64(3),np.array(3),F(3),3):
    for d in ('u8','u1','i8','f'): t((repr(st),d),lambda:np.arange(st,0,-1,dtype=d).tolist())
t('pad',lambda:np.pad(np.zeros(2,bool),1,constant_values=2**70).tolist()); t('pad2',lambda:np.pad(np.zeros(2,bool),1,constant_values=(0,2**70)).tolist()); t('pad3',lambda:np.pad(np.zeros(2,'i1'),1,constant_values=300).tolist()); t('pad4',lambda:np.pad(np.zeros(2,'d'),1,constant_values=2).tolist())
t('ndmax',lambda:np.array([[1,2],[3,4]],ndmax=1,dtype=object,copy=False))
t('b',lambda:s(np.zeros(4,'i1'),slice(None),[1.5,F(5,2),3.5,True])); t('b2',lambda:s(np.zeros(4,'i4'),slice(None),[1.5,2.5,3.5,np.float32(2)]))
