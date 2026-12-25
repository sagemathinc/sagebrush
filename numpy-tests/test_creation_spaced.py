# np.linspace, np.logspace and np.geomspace over many kinds of endpoint and dtype.
# Each expression's value, dtype, shape and flags, or its exception, and its warnings.
import numpy as np, warnings
from fractions import Fraction
from decimal import Decimal
F = Fraction
class Idx:
    def __init__(s, n): s.n = n
    def __index__(s): return s.n
class Flt:
    def __float__(s): return 2.5
class IntSub(int): pass
class FltSub(float): pass

class Arr:
    def __array__(s, dtype=None, copy=None): return np.array([1, 2, 3], dtype=dtype)
class Seq:
    def __len__(s): return 3
    def __getitem__(s, i):
        if i >= 3: raise IndexError
        return i * 2
class Bad: pass
a23 = np.arange(6.).reshape(2, 3)
f23 = np.asfortranarray(a23)
t234 = np.arange(24).reshape(2, 3, 4).transpose(1, 0, 2)
sub = a23.view()
def d(r):
    if isinstance(r, np.ndarray):
        fl = "".join(c for c, v in zip("CFOW", (r.flags.c_contiguous, r.flags.f_contiguous, r.flags.owndata, r.flags.writeable)) if v)
        return "%s %s %s %s %s" % (type(r).__name__, r.dtype.str, r.shape, fl, r.tolist() if r.size < 80 else (r.ravel()[:3].tolist(), r.ravel()[-3:].tolist()))
    if isinstance(r, (tuple, list)): return type(r).__name__ + "(" + "; ".join(d(x) for x in r) + ")"
    return "%s %r" % (type(r).__name__, r)
def t(s):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try: out = d(eval(s))
        except Exception as e: out = "%s: %s" % (type(e).__name__, str(e)[:200])
    print(s, "->", out, *["[%s: %s]" % (x.category.__name__, str(x.message)[:150]) for x in w])
from collections import deque, OrderedDict, UserList, UserDict, namedtuple, ChainMap
import array as arr_mod, types
P = namedtuple("P", "x y")
class NoLen:
    def __getitem__(s, i): raise IndexError
class BadLen(NoLen):
    def __len__(s): raise ValueError("no")
class KeyErr:
    def __len__(s): return 2
    def __getitem__(s, i): raise KeyError(i)
class ValErr:
    def __len__(s): return 2
    def __getitem__(s, i): raise ValueError("item")
for s in r'''
np.linspace(0,3,4,dtype=np.dtype)
np.linspace(0,3,4,dtype=())
np.logspace(0,1,2,dtype=())
np.geomspace(1,100,3,dtype=())
np.linspace(0,3,4,dtype=('f4',))
np.logspace(0,1,2,dtype=('f4',))
np.geomspace(1,100,3,dtype=('f4',))
np.linspace(0,3,4,dtype=b'f4')
np.logspace(0,1,2,dtype=b'f4')
np.geomspace(1,100,3,dtype=b'f4')
np.linspace(0,3,4,dtype=np.array([1]))
np.logspace(0,1,2,dtype=np.array([1]))
np.linspace(0,1,2,device=None)
np.linspace(0,1,2,device='cpu')
np.linspace(0,1,2,device='gpu')
np.linspace(0,1,2,device=1)
np.linspace(0,1,2,device='')
np.linspace(0,1,2,device=np.str_('cpu'))
np.logspace(0,2,3,base=2**64)
np.logspace(0,2,3,base=-2**63-1)
np.linspace(F(1,3),3)[[0,1,-1]]
np.linspace(F(1,3),3,4)
np.linspace(3,F(1,3),4)
np.linspace(F(1,3),F(1,3),3)
np.linspace(F(1,3),3,4,endpoint=False)
np.linspace(3,F(1,3),4,retstep=True)
np.linspace(F(1,3),3,1,retstep=True)
np.linspace(F(1,3),3,0,retstep=True)
np.linspace(F(1,3),3,1,endpoint=False,retstep=True)
np.linspace(3,F(1,3),4,dtype=object)
np.linspace(3,F(1,3),3,axis=-1)
np.linspace([1,2],F(1,3),3)
np.linspace(np.float32(1),F(1,3),3)
np.linspace(1j,F(1,3),3)
np.logspace(0,F(1,3),3)
np.logspace(F(1,3),1,3)
np.logspace(F(1,3),1,3,base=2)
np.linspace(Decimal('1.5'),3)[[0,1,-1]]
np.linspace(Decimal('1.5'),Decimal('1.5'),3)
np.linspace(3,Decimal('1.5'),4,retstep=True)
np.linspace(Decimal('1.5'),3,1,retstep=True)
np.linspace(Decimal('1.5'),3,0,retstep=True)
np.linspace(Decimal('1.5'),3,1,endpoint=False,retstep=True)
np.linspace(3,Decimal('1.5'),4,dtype=object)
np.linspace([1,2],Decimal('1.5'),3)
np.linspace(np.float32(1),Decimal('1.5'),3)
np.linspace(1j,Decimal('1.5'),3)
np.logspace(0,Decimal('1.5'),3)
np.logspace(Decimal('1.5'),1,3)
np.linspace(None,3)[[0,1,-1]]
np.linspace(None,3,4)
np.linspace(3,None,4)
np.linspace(3,None,4,dtype=object)
np.linspace(3,None,3,axis=1)
np.linspace([1,2],None,3)
np.linspace(1j,None,3)
np.logspace(0,None,3)
np.logspace(None,1,3)
np.logspace(None,1,3,base=2)
np.linspace(3,Bad(),4,dtype=object)
np.linspace(3,Bad(),3,axis=1)
np.linspace([1,2],Bad(),3)
np.linspace(1j,Bad(),3)
np.linspace(np.float32(1),FltSub(1.5),3)
np.linspace(np.float32(1),IntSub(2),3)
np.linspace(np.array([F(1,3)]),3)[[0,1,-1]]
np.linspace(np.array([F(1,3)]),3,4)
np.linspace(3,np.array([F(1,3)]),4)
np.linspace(3,np.array([F(1,3)]),4,retstep=True)
np.linspace(np.array([F(1,3)]),3,1,retstep=True)
np.linspace(np.array([F(1,3)]),3,0,retstep=True)
np.linspace(3,np.array([F(1,3)]),4,dtype=int)
np.linspace(3,np.array([F(1,3)]),4,dtype='u1')
np.linspace(3,np.array([F(1,3)]),4,dtype='f4')
np.linspace(3,np.array([F(1,3)]),4,dtype=complex)
np.linspace(3,np.array([F(1,3)]),4,dtype=object)
np.linspace(3,np.array([F(1,3)]),3,axis=-1)
np.linspace(3,np.array([F(1,3)]),3,axis=1)
np.linspace([1,2],np.array([F(1,3)]),3)
np.linspace(1j,np.array([F(1,3)]),3)
np.logspace(0,np.array([F(1,3)]),3)
np.logspace(np.array([F(1,3)]),1,3)
np.logspace(np.array([F(1,3)]),1,3,base=2)
np.logspace(0,2,3,base=np.array([F(1,3)]))
np.logspace(-1,2,3,base=np.array([F(1,3)]),dtype='f4')
np.linspace([1,2],10**400,3)
np.linspace(np.float32(1),10**400,3)
np.linspace(0,F(1),0)
np.linspace(0,F(1),1)
np.linspace(0,F(1),True)
np.linspace(deque([1,2]),3,3)
np.linspace(deque([1,2]),3,3)[1]
np.linspace(deque(),3,3)
np.linspace(deque(),3,3)[1]
np.linspace([deque([1,2]),deque([3,4])],3,3)
np.linspace([deque([1,2]),deque([3,4])],3,3)[1]
np.linspace([deque([1,2]),[3,4.5]],3,3)
np.linspace([deque([1,2]),[3,4.5]],3,3)[1]
np.linspace([deque([1]),deque([1,2])],3,3)
np.linspace([deque([1]),deque([1,2])],3,3)[1]
np.linspace(deque([deque([1,2]),[3,4]]),3,3)
np.linspace(deque([deque([1,2]),[3,4]]),3,3)[1]
np.linspace(UserList([1,2]),3,3)
np.linspace(UserList([1,2]),3,3)[1]
np.linspace(arr_mod.array('d',[1,2]),3,3)
np.linspace(ValErr(),3,3)
np.linspace(ValErr(),3,3)[1]
np.linspace(ChainMap({1:2}),3,3)
np.linspace(deque([F(1,2),1]),3,3)
np.linspace(deque([F(1,2),1]),3,3)[1]
np.linspace([1,deque([1,2])],3,3)
np.linspace({1:2}.keys(),3,3)
np.linspace({1:2}.keys(),3,3)[1]
np.linspace({1:2}.items(),3,3)
np.linspace(deque([a23,a23]),3,3)
np.linspace(deque([a23,a23]),3,3)[1]
np.linspace([Seq(),[1,2,3]],3,3)
np.linspace([Seq(),[1,2,3]],3,3)[1]
np.linspace([Seq(),Seq()],3,3)
np.linspace([Seq(),Seq()],3,3)[1]
'''.strip().split('\n'):
    t(s)
