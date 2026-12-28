# numpy.lib: stride_tricks, scimath (np.emath), mixins, array_utils, NumpyVersion and Arrayterator; np.bmat, np.frompyfunc
# and np.broadcast. Results, types and the words of the errors, as NumPy 2.5.1.
import random
import warnings
import numpy as np

warnings.simplefilter("ignore")


def t(s):
    try:
        r = eval(s)
    except Exception as e:
        print(s, "=>", type(e).__name__, e)
        return
    print(s, "=>", type(r).__name__, getattr(r, "dtype", ""), getattr(r, "shape", ""), repr(r).replace("\n", " "))


as_, sw, E, L = np.lib.stride_tricks.as_strided, np.lib.stride_tricks.sliding_window_view, np.emath, np.lib
x, f = np.arange(6), np.arange(12.0).reshape(3, 4)


class C:
    __array_ufunc__ = None


for s in """np.lib.scimath is np.emath
np.lib.stride_tricks.__all__
sorted(n for n in dir(np.lib.stride_tricks) if n[0]!='_')
np.lib.scimath.__all__
np.lib.mixins.__all__
np.lib.array_utils.__all__
np.lib.foo
np.lib.emath
np.lib.function_base
sw(x,3)
sw(x,(3,))
sw(x,3).flags.writeable
sw(x,3,writeable=True).flags.writeable
sw(x,7)
sw(x,-1)
sw(x,0)
sw(f,2)
sw(f,(2,2)).shape
sw(f,2,axis=0)
sw(f,2,axis=-1).shape
sw(f,(2,2),axis=(1,1)).shape
sw(f,(2,2),axis=0)
sw(f,2,axis=2)
sw(f[::-1,::2],(2,2))
sw(f.T,(2,3))[1,0]
sw([1,2,3],2)
sw(np.array(5),())
sw(x,2.0)
sw(np.array(['ab','c','d']),2)
sw(np.array([1,None,'a'],object),2)
sw(x,3).sum(axis=1)
as_(x,(2,3))
as_(x,(3,3),(8,8))
as_(x,(3,3),(8,8)).flags.writeable
as_(x,(3,3),(8,8),writeable=False).flags.writeable
as_(x[::2])
as_(x[1:],(2,2),(8,16))
as_(x,(2,3),(24,8),check_bounds=True)
as_(x,(7,),(8,),check_bounds=True)
as_(x,(3,),(-8,),check_bounds=True)
as_(x[5:],(6,),(-8,),check_bounds=True)
as_(x,(3,))
as_(x,(3,),(0,))
as_(x,(0,),(8,))
as_(x,(2,-1),(8,8))
as_(x,(2,2),(8,))
as_(x,3)
np.shares_memory(as_(x,(3,3),(8,8)),x)
as_(np.zeros((2,2),'i2'),(2,),(2,))
E.sqrt(-1)
E.sqrt([-1,4])
E.sqrt([1,4])
E.sqrt(complex(-4.0,-0.0))
E.sqrt(np.float32(-2))
E.sqrt(np.int8(-2))
E.sqrt(np.array([-1.,2.],'f4'))
E.log(-np.e)
E.log(0)
E.log([-1,2.])
E.log2(-8)
E.log2([-4,-8,8])
E.log10([-10,-100,100])
E.logn(2,[4,8])
E.logn(2,[-4,-8,8])
E.logn(-2,4)
E.power(-2,2)
E.power([2,4],2)
E.power([2,4],-2)
E.power([-2,4],2)
E.power([2,4],[2,4])
E.power(-1,.5)
E.power(2,-1)
E.arccos(2)
E.arccos([1,2])
E.arcsin(0)
E.arcsin([0,-2])
E.arctanh([0,2])
E.arctanh(1)
E.arctanh(np.eye(2))
E.sqrt(np.array([-1,2],object))
L.NumpyVersion('1.8.0')
L.NumpyVersion('1.8.0')<'1.8.1'
L.NumpyVersion('1.8.0rc1')<'1.8.0'
L.NumpyVersion('1.8')
L.NumpyVersion('1.8.0')==3
L.NumpyVersion('2.0.0.dev-1')<'2.0.0'
L.NumpyVersion('1.8.0b2').pre_release
[L.NumpyVersion(np.__version__)>='1.20.0']
(lambda b:b[1]-b[0])(L.array_utils.byte_bounds(f[::-1,::2]))
L.array_utils.normalize_axis_index(-1,3)
L.array_utils.normalize_axis_index(3,3)
L.array_utils.normalize_axis_index(-4,3,msg_prefix='foo')
L.array_utils.normalize_axis_tuple((0,-1),3)
L.array_utils.normalize_axis_tuple((0,0),3)
L.array_utils.normalize_axis_tuple((0,0),3,argname='ax')
L.array_utils.normalize_axis_tuple((0,0),3,allow_duplicate=True)
L.array_utils.normalize_axis_tuple(5,3,argname='ax')
[b for b in L.Arrayterator(np.arange(24).reshape(2,3,4),5)][:2]
L.Arrayterator(np.arange(24).reshape(2,3,4),5)[:,1].shape
np.bmat([[f,f],[f,f]]).shape
np.bmat('f,f; f,f').shape
np.bmat('f x')
np.bmat('zz')
np.bmat([[1,2],[3,4]])
np.bmat([f,f]).shape
np.bmat(f).shape
np.bmat([[np.eye(2),np.zeros((2,1))]])
np.bmat('A,B',{'A':np.eye(2)},{'B':np.ones((2,2))})
np.bmat('A,B',{'A':np.eye(2)})
np.bmat(3)
np.bmat([[f,x]])""".split("\n"):
    t(s)
low, high = L.array_utils.byte_bounds(f)
print(high - low, L.array_utils.byte_bounds(f[1:])[0] - low, L.array_utils.byte_bounds(f)[0] == low)


class A(np.lib.mixins.NDArrayOperatorsMixin):
    def __init__(s, v):
        s.v = np.asarray(v)

    def __array_ufunc__(s,u,m,*i,out=(),**k):
        i=tuple(q.v if isinstance(q,A) else q for q in i)
        if out: k['out']=tuple(q.v for q in out)
        r=getattr(u,m)(*i,**k); return tuple(map(A,r)) if type(r) is tuple else A(r)
    def __repr__(s): return "A(%r)"%(s.v,)
a=A([1,2,3])


a = A([1, 2, 3])
for s in "a+1|1-a|a*a|a/2|a//2|a%2|divmod(a,2)|divmod(7,a)|a**2|2**a|a<<1|a>>1|a&1|a|a^3|-a|+a|abs(a)|~a|a<2|a<=2|a==2|a!=2|a>2|a>=2|a+C()|C()+a|a@a|a.__iadd__(3)|np.arange(3)+a".split("|"):
    t(s)


def add(a, b):
    return a + b


def two(a):
    return a, a * 2


def bad(a):
    raise KeyError("k")


F, B = np.frompyfunc, np.broadcast
o, h, d, w, g = F(add, 2, 1), F(hex, 1, 1), F(divmod, 2, 2), F(two, 1, 2), F(max, 2, 1, identity=0)
z, n0 = F(lambda: 1, 0, 1), F(print, 1, 0)
x, f, out = np.arange(4), np.arange(6.0).reshape(2, 3), np.empty(4, object)
b, c = B(np.arange(3).reshape(3, 1), np.arange(2)), B([1, 2], [[1], [2]], 3)
for s in """o
h
type(o)
o.nin,o.nout,o.nargs,o.ntypes,o.types,o.identity,o.signature
o.__name__
d.nin,d.nout,d.types,d.ntypes
g.identity
o.__doc__
o(1,2)
type(o(1,2))
o(x,1)
o(x,x[:,None])
o(f,f)
h(x)
h(3)
h(1.5)
d(x,2)
d(7,2)
w(f)
w('ab')
o('a','b')
o(np.array(['a','b']),'c')
o([1,'a'],[2,'b'])
o(None,1)
F(bad,1,1)(x)
o(x)
o(x,x,x,x)
o(x,1,out)
out
o(x,1,out=out) is out
o(x,1,out=np.zeros(4))
o(x,1,out=np.zeros(4,int),casting='unsafe')
o(x,1,out=np.zeros(3,object))
o(x,1,dtype=object)
o(x,1,dtype=float)
o(x,1,where=[True,False,True,True])
o(x,1,where=[True,False,True,True],out=np.zeros(4,object))
o.reduce(x)
o.reduce([])
g.reduce(np.array([],object))
g.reduce(x)
g.reduce(f,axis=1)
g.reduce(f)
o.reduce(f,axis=0)
o.reduce(f,axis=(0,1))
o.reduce(f,keepdims=True)
o.reduce(f,initial=10)
o.reduce(f,axis=None)
o.accumulate(x)
o.accumulate(f,axis=1)
o.reduceat(x,[0,2])
o.outer(x,[1,2])
o.at(x,[0,0],5)
(lambda q:(o.at(q,[0,0],5),q))(x.astype(object))
h.reduce(x)
d.reduce(x)
F(3,1,1)
F(add,40,40)
F(add,nin=2,nout=1)(1,2)
F(add,2.0,1)
F(add,1,1)(x)
z()
n0
n0(3)
F(len,1,1)([[1],[1,2]])
F(len,1,1)(np.array([[1],[1,2]],object))
F(float,1,1)(x).astype(float)
o(np.float64(1),2)
o(np.array(3),4)
o(x>1,1)
o(np.zeros((0,3)),1)
F(type,1,1)(x)
F(type,1,1)(f[0])
F(type,1,1)(x>1)
F(type,1,1)(np.array(['a']))
F(type,1,1)(np.float32([1]))
F(add,2,1).__call__(1,2)
isinstance(o,np.ufunc)
hash(o)!=0
o==F(add,2,1)
F(lambda a,b:a+b,2,1).__name__
F(int.__add__,2,1)
F(np.add,2,1)(x,1)
F(ascii,1,1)(np.array(['é']))
o(np.matrix([[1,2]]),1)
np.vectorize(add)(x,1)
b.shape,b.nd,b.ndim,b.size,b.numiter,b.index
list(b)
next(b)
(b.reset(),next(b),next(b),b.index)
c.shape,c.numiter,c.ndim
list(c)[:3]
B(1).shape,list(B(1))
B([1,2],[1,2,3])
B([1,2],a=1)
B(np.zeros((2,3)),B(np.zeros(3),1)).numiter
list(B('ab',[1,2]))
list(B([1.5,2],np.array(['a','b'])))
B(np.zeros((0,3)),1).size
B(*[1]*65)
B(*[1]*64).numiter
[u+v for u,v in B([1,2],[10,20])]
g.reduce(f,axis=(0,1))
g.reduce(f,axis=None)
g.reduce(f,axis=None,initial=9)
F(max,2,1,identity=None).reduce(f,axis=None)
F(max,2,1,identity=None).reduce([])
F(max,2,1,identity=None).identity
o.reduce(f,where=f>1)
o.reduce(f,where=f>1,initial=0)
d(x,2,out=(out,None))
d(x,2,out=(None,np.zeros(4)),casting='unsafe')
d(x,2,out=(None,np.zeros(4)))
d(x,2,where=[True,False,True,False])
w(np.arange(6).reshape(2,3).T)[1].flags.f_contiguous
o(np.arange(6).reshape(2,3).T,1).flags.f_contiguous
o(np.arange(6).reshape(2,3),1,order='F').flags.f_contiguous
o(x,1,signature='OO->O')
o(x,1,subok=False)
F(add,2,1,identity=5).reduce([])
F(add,2,1,identity=5).reduce([1])
F(add,2,1,foo=5)
F(str.upper,1,1)(np.array(['ab','c']))
F(lambda *v:len(v),5,1)(1,2,3,4,[5,6])""".split("\n"):
    t(s)

rnd = random.Random(97)
for n in range(200):
    shape = tuple(rnd.randint(1, 5) for _ in range(rnd.randint(1, 3)))
    v = np.arange(np.prod(shape)).astype(rnd.choice(["i4", "f8", "c16", "?", "O"])).reshape(shape)
    v = v[tuple(slice(None, None, rnd.choice([1, 1, 2, -1])) for _ in shape)]
    if rnd.random() < 0.3:
        v = v.T
    axis = rnd.choice([None, rnd.randrange(-v.ndim, v.ndim), tuple(rnd.randrange(v.ndim) for _ in range(rnd.randint(1, 2)))])
    k = v.ndim if axis is None else len(axis) if isinstance(axis, tuple) else 1
    window = tuple(rnd.randint(0, 3) for _ in range(k))
    if not isinstance(axis, tuple) and axis is not None:
        window = window[0]
    try:
        r = sw(v, window, axis)
        print(n, r.shape, r.strides, r.ravel().tolist()[:40], r.flags.writeable)
    except ValueError as e:
        print(n, e)
    shape = tuple(rnd.randint(0, 4) for _ in range(rnd.randint(0, 3)))
    strides = tuple(rnd.randint(-2, 3) * v.itemsize for _ in shape)
    base = np.arange(30).astype(v.dtype)
    at = rnd.randint(0, 20)
    try:
        r = as_(base[at:], shape, strides, check_bounds=True)
        print(n, r.tolist(), r.strides, r.flags.c_contiguous)
    except ValueError as e:
        print(n, e)
