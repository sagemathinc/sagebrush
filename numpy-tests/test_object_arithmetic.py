# Arithmetic on object arrays (dtype=object): NumPy's object loops call each element's own operators and methods, and
# its reductions fold with them. Python integers past 64 bits are such objects.
import warnings
import numpy as np
from fractions import Fraction as Q
warnings.simplefilter("ignore")


def show(rows, env):
    for x in rows:
        try:
            r = eval(x, dict(globals(), **env))
            print(x, "->", type(r).__name__, getattr(r, "dtype", "-"), repr(r).replace("\n", ""))
        except Exception as e:
            print(x, "!!", type(e).__name__, e)


a, b = np.array([2**70, 3], dtype=object), np.array([1, 2], dtype=object)
ROWS = [
    'np.negative(a)', '-a', '+a', 'abs(a)', 'np.abs(a)', 'np.square(a)', 'np.sign(a)', 'np.sqrt(a)', 'np.floor(a)', 'np.reciprocal(a)',
    'np.conjugate(a)', 'a.conj()', 'a.sum()', 'np.sum(a)', 'a.prod()', 'a.mean()', 'a.max()', 'a.min()', 'np.maximum(a,b)', 'a.dot(b)', 'np.dot(a,b)',
    'a@b', 'm@m', 'm.sum(axis=0)', 'm.sum(axis=1,keepdims=True)', 'np.cumsum(a)', 'np.add(a,b)', 'np.add(a,1)', 'a+1', '1+a', 'a*2**65', 'a*1.5',
    'np.multiply(a,2)', 'np.power(a,2)', 'a**2', 'a//2', 'a%2', 'divmod(a,2)', 'np.floor_divide(a,2)', 'np.less(a,b)', 'a<b', 'a==b',
    'np.add.reduce(a)', 'np.add.accumulate(a)', 'np.add.outer(a,b)', 'np.diff(a)', 'np.outer(a,b)', 'np.inner(a,b)', 'np.trace(m)', 'm.T',
    'np.sort(a)', 'np.argmax(a)', 'np.unique(a)', 'np.where(a>2,a,0)', 'np.concatenate([a,b])', 'a.astype(float)', 'np.array([1,2])*2**70',
    'np.array([1.,2.])*2**70', 'np.array([1,2])+2**70', 'np.array([1,2])<2**70', 'np.std(a)', 'np.var(a)', 'np.median(a)', 'np.linspace(0,2**70,3)',
    'np.arange(3)*2**63', 'np.any(a)', 'np.all(a)', 'np.sin(a)', 'np.isnan(a)', 'np.round(a)', 'a.round()', 'np.clip(a,0,5)', 'np.add(2**70,1)',
    'np.negative(2**70)', 'np.square(2**70)', 'np.maximum(2**70,1)', 'np.mean([2**70,1])', 'np.sum([2**70,1])', 'np.square([2**70])',
    'np.prod([2**40,2**40])', 'np.divide(a,2)', 'a/2', 'a.item(0)', 'np.zeros(2,dtype=object)', 'np.invert(a)', 'a&1', 'np.bitwise_and(a,1)',
    'np.gcd(a,b)', 'np.matmul(m,m)', "np.einsum('i,i',a,b)", 'np.kron(a,b)', 'np.vdot(a,b)', 'np.cross(a,b)', 'np.count_nonzero(a)', 'np.nonzero(a)',
    'np.array_equal(a,a)', 'np.uint64(2**63)+1', 'np.full(2,2**63)', 'np.full(2,2**65)', 'np.zeros(2)+2**65',
]
show(ROWS, dict(a=a, b=b, m=np.array([[2**70, 3], [1, 2]], dtype=object)))

m = np.array([[2**70, 3, 1], [1, 2, 9]], dtype=object)
env = dict(
    a=np.array([2**70, 3, 5, 7], dtype=object), m=m, F=np.asfortranarray(m), z=np.array([], dtype=object),
    e=np.zeros((0, 3), dtype=object), d0=np.array(2**70, dtype=object), f=np.array([1.5, 2.5], dtype=object),
    q=np.array([Q(1, 2), Q(3, 4)], dtype=object), s=np.array(["a", "b"], dtype=object),
    t=np.array([True, False], dtype=object), n=np.array([None, 1], dtype=object))
ROWS = [
    'd0+1', '-d0', 'd0*np.array([1,2])', 'np.add(d0,1)', 'abs(d0)', 'np.sqrt(d0)', 'np.square(d0)', 'a[::2]+1', 'a[::-1]*2',
    '(F+1).flags.f_contiguous', '(F+m).flags.c_contiguous', '(-F).flags.f_contiguous', 'F+1', 'F.sum(axis=0)', 'm.sum(axis=(0,1))', 'm.sum(axis=())',
    'm.prod(axis=1)', 'm.max(axis=0)', 'm.min(axis=1,keepdims=True)', 'm.cumsum(axis=1)', 'm.cumsum()', 'm.cumprod(axis=0)', 'np.argmax(m,axis=1)',
    'np.argmin(m,axis=0)', 'np.argmin(m)', 'z.sum()', 'z.prod()', 'z.max()', 'e.sum(axis=0)', 'e.max(axis=0)', 'e.max(axis=1)', 'np.any(z)',
    'np.all(z)', 'np.any(m,axis=0)', 'np.all(m>1,axis=1)', 'np.mean(m,axis=0)', 'np.std(m,axis=0)', 'np.var(q)', 'np.mean(q)', 'np.sum(q)',
    'np.mean(f)', 'np.std(f)', 'np.sum(f)', 'np.sum(s)', 's+s', "s+'c'", "'c'+s", 's*2', 'np.max(s)', 'n+1', '-n', 'np.sum(n)', 'np.any(n)',
    'np.sum(t)', 't+t', '~t', 't&t', 'np.logical_not(a)', 'np.logical_and(a,0)', 'np.logical_or(a,0)', 'np.logical_xor(a,a)', 'np.floor(q)',
    'np.ceil(q)', 'np.trunc(q)', 'np.floor(f)', 'np.rint(f)', 'np.sign(q)', 'np.sign(n)', 'np.exp(f)', 'np.sqrt(q)', 'np.absolute(q)',
    'np.reciprocal(q)', 'np.conjugate(q)', 'np.isnan(f)', 'np.isfinite(a)', 'np.sum([2**62,2**62],dtype=object)',
    'np.sum(np.array([2**62,2**62]),dtype=object)', 'np.cumsum([2**62,2**62],dtype=object)', 'np.prod([2**40,2**40],dtype=object)',
    'np.add(a,1,where=[True,False,True,False],out=np.zeros(4,dtype=object))', 'np.sum(a,where=[True,False,True,False])', 'np.sum(a,initial=10)',
    'np.max(a,initial=2**80)', 'np.sum(a,dtype=float)', 'np.mean(a,dtype=float)', 'a+None', "a+'x'", 'a+[1,2,3,4]', '[1,2,3,4]+a', '(1,2,3,4)-a',
    'a+[1,2]', 'a/0', 'a//0', 'a%0', 'a**-1', 'a**0.5', '2**np.array([3,70],dtype=object)', 'a<<1', 'a>>1', 'a^1', 'a|1', 'a@[1,2,3,4]',
    '[1,2,3,4]@a', 'm@a', 'm@m.T', 'm.dot([1,2,3])', 'np.dot(m,2)', 'np.dot(2,a)', 'np.dot(a,2.5)', 'np.multiply.reduce(a)', 'np.maximum.reduce(a)',
    'np.add.reduce(m)', 'np.add.reduce(m,axis=None)', 'np.multiply.accumulate(a)', 'np.maximum(a,4)', 'np.minimum(4,a)', 'np.fmax(a,4)',
    'np.hypot(a,1)', 'np.arctan2(a,1)', 'np.float64(2)*a', 'a*np.float64(2)', 'np.int64(2)*a', 'a*np.int8(2)', 'np.array([1,2,3,4])*a',
    'a*np.array([1,2,3,4])', 'np.array([1.5,2,3,4])*a', "np.array(['a','b','c','d'])+s", 'a.round(2)', 'np.around(f,1)', 'np.median(m,axis=0)',
    'np.average(a)', 'np.average(a,weights=[1,2,3,4])', 'np.ediff1d(a)', 'np.gradient(f)', 'np.trapezoid(a)', 'np.percentile(a,50)',
    'np.quantile(f,0.5)', 'np.nansum(a)', 'np.nanmean(f)', 'np.nanmax(a)', 'np.trace(m)', 'np.bincount(a)', 'np.convolve(a,[1,2])',
    'np.correlate(a,[1,2])', 'np.polyval(a,2)', 'np.polyval([1,2],2**70)', 'np.interp(1,[0,2],f)', 'np.digitize(a,[1,4])', 'np.searchsorted([1,4],a)',
    'np.linalg.norm(f)', 'np.tile(a,2)', 'np.repeat(a,2)', 'np.roll(a,1)', 'np.flip(a)', 'np.vstack([a,a]).sum(axis=0)', 'np.cross([1,2,3],m[0])',
    'np.apply_along_axis(sum,0,m)', 'np.dot(np.zeros((0,3),dtype=object).T,np.zeros((0,3),dtype=object))', 'np.less(2**70,1)',
    'np.equal(2**70,2**70)', '2**70*np.int64(1)', 'np.int64(1)<2**70', 'np.uint64(1)*2**64', 'np.arange(2**63,2**63+3)', 'np.arange(2**70,2**70+3)',
    'np.exp([2**63,1])', 'np.square([2**63])', 'np.sum([2**64,1])', 'np.log([2**64])', 'np.sin([1,2**64])', 'np.clip(m,0,4)',
    'np.where([True,False],2**70,0)', 'np.gcd(2**70,6)', 'np.absolute(-2**70)',
]
show(ROWS, env)


# in place: the array itself is written
def inplace(op, x, y):
    x = x.copy()
    y0, d = x, dict(x=x, y=y)
    try:
        exec("x" + op + "y", d)
        print(op, d["x"] is y0, repr(y0).replace("\n", ""))
    except Exception as e:
        print(op, type(e).__name__, repr(y0).replace("\n", ""))


a, m, F = env["a"], env["m"], env["F"]
for op, x, y in [("+=", a, 1), ("*=", a, a), ("-=", a, [1, 2, 3, 4]), ("/=", a, 2), ("//=", a, 0), ("**=", a, 2), ("+=", m, [1, 2, 3]),
                 ("+=", a, m[0]), ("+=", a[:1], a), ("+=", np.array([1, 2, 3, 4]), a), ("%=", a, 2), ("&=", a, 1), ("+=", a[::2], 1), ("+=", F, m)]:
    inplace(op, x, y)


# out=, where=, the methods of the ufuncs, and other operands
class Plain:
    def __radd__(self, o):
        return "radd", o


class Priority:
    __array_priority__ = 1000

    def __radd__(self, o):
        return "asked"


class Own:
    asked = 0

    def __array__(self, dtype=None, copy=None):
        Own.asked += 1
        return np.array([2**70], dtype=object)


def own(f):
    Own.asked = 0
    return f(Own()), Own.asked


def into(f, n=2):
    o = np.zeros(n, dtype=object)
    return f(o) is o, o


def at(uf, x, *args):
    x = x.copy()
    uf.at(x, *args)
    return x


def read_only():
    x = a.copy()
    x.flags.writeable = False
    x += 1


a = np.array([2**70, 3], dtype=object)
for name, f in [
    ("out-negative", lambda: into(lambda o: np.negative(a, out=o))), ("out-add", lambda: into(lambda o: np.add(a, 1, out=o))),
    ("out-float", lambda: np.add(a, 1, out=np.zeros(2))), ("out-unsafe", lambda: np.add(a, 1, out=np.zeros(2), casting="unsafe")),
    ("where-add", lambda: np.add(a, 1, where=np.array([True, False]), out=np.zeros(2, dtype=object))),
    ("where-negative", lambda: np.negative(a, where=np.array([False, True]), out=np.zeros(2, dtype=object))),
    ("sum-out", lambda: a.sum(out=np.zeros((), dtype=object))), ("sum-out-float", lambda: a.sum(out=np.zeros(()))),
    ("cumsum-out", lambda: into(lambda o: np.cumsum(a, out=o))), ("reduce-keepdims", lambda: np.add.reduce(a, keepdims=True)),
    ("reduce-initial", lambda: np.add.reduce(a, initial=5)), ("maximum-initial", lambda: np.maximum.reduce(a, initial=2**71)),
    ("outer", lambda: np.multiply.outer(a, a)), ("add-at", lambda: at(np.add, a, [0, 0], 1)), ("negative-at", lambda: at(np.negative, a, [0])),
    ("multiply-at", lambda: at(np.multiply, a, [0, 1], [2, 2**65])), ("read-only", read_only), ("plain", lambda: a + Plain()),
    ("priority", lambda: a + Priority()), ("text", lambda: a + "x"), ("None", lambda: a == None), ("column", lambda: a[:, None] + a),
    ("shapes", lambda: a + np.arange(3)), ("empty", lambda: np.array([], dtype=object) + 1), ("var-ddof", lambda: a.var(ddof=1)),
    ("mean-keepdims", lambda: a.mean(keepdims=True)), ("mean-empty", lambda: np.mean(np.array([], dtype=object))),
    ("lists", lambda: np.sum(np.array([[1], [2, 2]], dtype=object))), ("nonzero", lambda: a.nonzero()),
    ("own-negative", lambda: own(np.negative)), ("own-add", lambda: own(lambda x: np.add(x, 1))),
    ("own-beside", lambda: own(lambda x: a + x)), ("own-less", lambda: own(lambda x: np.less(x, 5))),
    ("less-out", lambda: np.less(a, 2**70, out=np.zeros(2, dtype=bool)))]:
    try:
        print(name, "->", repr(f()).replace("\n", ""))
    except Exception as e:
        print(name, "!!", type(e).__name__, e)


# One path for every form of an object loop: where=, out=, initial=, dtype=, casting=, axis, the order in memory.
def O(x, **k):
    return np.array(x, dtype=object, **k)


def changed(f, *args):
    r = f(*args)
    return args[0] if r is None else r


def itself(x):
    y = x
    y @= x
    return y


ROWS = [
    # at, of 0-d arrays as well, results past 64 bits
    'changed(np.add.at,O(3),(),2)', 'changed(np.add.at,O([2**62]),[0],1)', 'changed(np.add.at,O([2**62]),[0,0],2**62)',
    'changed(np.negative.at,O(3),())', 'changed(np.multiply.at,O([[1,2],[3,4]]),(0,[0,0]),3)', "changed(np.add.at,O(['a','b']),[1,1],'c')",
    # the mask of a call: elements only where it holds, None elsewhere
    'np.negative(O([1,2,3]),where=[True,False,True])', "np.add(O([1,'a']),1,where=[True,False])", 'np.negative(O(1),where=False)',
    'np.divide(O([1,1]),O([1,0]),where=[True,False])', 'np.divide(O([1,1]),O([1,0]),where=[True,False],out=np.zeros(2,dtype=object))',
    'np.less(O([1,2]),2,where=[True,False],out=np.zeros(2,bool))', 'np.add(O([1,2]),1,where=[True,False,True])',
    # initial= as it is given, first
    'np.sum(O([1]),initial=0.5)', "np.sum(O(['a','b']),initial='X')", 'np.prod(O([2]),initial=Q(1,2))', "np.sum(O(['a']),initial=1)",
    'np.max(O([1,2]),initial=2.5)', 'np.subtract.reduce(O([1,2]),initial=10)', 'np.sum(O([]),initial=None)',
    # the order in memory
    "O([['a','b'],['c','d']]).T.sum()", 'O([[1e20,1.],[-1e20,2.]]).T.sum()', "O([['a','b'],['c','d']]).T.sum(axis=0)",
    "np.add.reduce(O([['a','b'],['c','d']],order='F'),axis=None)", "O(['a','b','c'])[::-1].sum()",
    # out= of another dtype
    'np.sum(O([0.6,0.6]),out=np.zeros((),int))', 'np.prod(O([1.9,1.9]),out=np.zeros((),int))', 'np.sum(O([1,2]),out=np.zeros(()))',
    'np.sum(O([[1,2],[3,4]]),axis=0,out=np.zeros(2))', 'np.add(O([1,2]),1,out=np.zeros(2))',
    # the logical reductions give an element
    'np.logical_or.reduce(O([3,0]))', "np.logical_and.reduce(O(['a','b']))", 'np.logical_or.reduce(O([]))', 'np.logical_and.reduce(O([]))',
    'np.any(O([0,3]))', 'np.all(O([1,[]]))', 'np.logical_xor.reduce(O([3,0]))',
    # masks of a reduction, and the identities
    'np.sum(O([3,0]),where=[True,False],dtype=float)', 'np.sum([1,2],where=[True,False],dtype=object)', 'np.sum(O([]),where=False)',
    'np.prod(O([]),where=False)', 'np.sum(O([1,2]),where=[True,False],initial=0)', 'np.sum(O([1,2]),where=[True,False])',
    'np.max(O([1,2]),where=[True,False],initial=0)', 'np.max(O([]),where=False)', 'np.subtract.reduce(O([]))', 'np.subtract.reduce(O([[1,2]]),axis=None)',
    # accumulate
    'np.subtract.accumulate(O([3,0]))', 'np.subtract.accumulate(O([3,0]),dtype=object)', 'np.maximum.accumulate(O([2**63,2]))',
    'np.add.accumulate(O([[1,2],[3,4]]),axis=None)', 'np.add.accumulate([[1,2],[3,4]],axis=None)', 'np.add.accumulate(O(1))',
    'np.add.accumulate(O([1,2]),axis=())', "np.add.accumulate(O(['a','b','c']))", 'np.cumsum(O([[1,2],[3,4]]).T)',
    # mean, var, average
    'np.var(O([1.,3.]),ddof=0.5)', 'np.var(O([1j,-1j]))', 'np.std(O([1j,-1j]))', 'np.var(O([1+1j,2]))', 'np.var(O([1,3]))',
    'np.var(O([[1,2],[3,4]]),axis=0)', 'np.mean(O([1,2]),out=np.zeros(()))', 'np.mean(O([Q(1,2),1]))', 'np.average(O([1,2]))',
    'np.average(O([1,2]),weights=[1,3])', 'np.average(O([1,2]),weights=[1,-1])', 'np.mean(O([1,2]),out=O(0))',
    # dot and @
    'np.dot(O(3),O(3))', 'np.dot(O([1,2]),O([1,2]),out=np.zeros(()))', 'np.dot(O([1,2]),O([1,2]),out=O([0]))',
    'np.dot(O([1,2]),O([1,2]),out=O(0))', 'np.dot([1.,2.],[1.,2.],out=np.zeros(1))', 'np.dot(O([1]),O([2]),out=5)',
    'itself(O([[1,2],[3,4]]))', 'itself(O([[1,2],[3,4]]).T)',
    # casting=
    "np.add(O([1,2]),np.array([1,2]),casting='no')", "np.add(O([1,2]),1,casting='no')", "np.add(O([1,2]),O([1,2]),casting='no')",
    "np.add(O([1,2]),np.int64(1),casting='equiv')", "np.add(O([1,2]),np.array([1,2]),casting='safe')",
    # clip
    '[np.clip(x,None,None) is x for x in [O([1,2])]]', 'np.clip(O([1,2]),None,None)', 'np.clip(O([1,2,3]),2,None)', "np.clip(O(['a','c']),'b','d')",
    'np.clip(O([1,5]),2,3,where=[True,False],out=O([7,8]))', 'np.clip(O([1,2]),2,3,out=np.zeros(2))',
    'np.ptp(O(Q(5)))', 'np.ptp(O([Q(1,2),Q(1,3)]))', 'np.clip(np.arange(3),1,Q(3,2))', 'np.clip(np.arange(3,dtype=np.int8),[2**70],300)', 'np.clip(np.arange(3),-2**70,[2**70])', 'np.clip(np.arange(3),2**70,[1])',
    'np.var(O([2-1j,1.5]),dtype=complex)', 'np.dot(O([1]),O([1,2]))',
    'np.logical_xor(O([1,2]),[0,3],dtype=bool)', 'np.conjugate(O(1j))', 'np.equal.reduce(O([1,2]))',
    # a function without a loop of objects, or without a method
    'np.float_power(O([1]),2)', 'np.exp(2**64)', 'np.sqrt(2**64)', 'np.exp(O([1,2]))', 'O([1+2j]).conjugate()', 'O([1+2j]).conj()',
]

def fixed(f):
    # (an array that is read-only, and what is left in it after f was refused)
    a = O([-1, 3, 12])
    a.flags.writeable = False
    try:
        f(a)
    except ValueError:
        return a, 'refused'
    return a


def halves(shape, axis, dtype=object, order='C', **kw):
    # (halves but for the first and last of each line: the sum shows where it was cast into the integer out)
    a = np.full(shape, 0.5, dtype=dtype, order=order)
    a[..., 0] = a[..., -1] = 0
    out = np.zeros(np.ones(shape).sum(axis=axis).shape, int)
    return np.sum(a, axis=axis, out=out, dtype=object, **kw).ravel()[:4]


ROWS2 = [
    # out= that is read-only
    'fixed(lambda a: np.clip(a,0,10,out=a))', 'fixed(lambda a: np.clip(a,0,None,out=a))', 'fixed(lambda a: np.clip(a,None,None,out=a))', 'fixed(lambda a: a.clip(0,10,out=a))',
    'fixed(lambda a: np.clip([1.,2.,3.],0,2,out=a))', 'fixed(lambda a: np.add(a,1,out=a))', 'fixed(lambda a: np.add(a,1,out=a,where=[True,False,True]))', 'fixed(lambda a: a.__iadd__(1))',
    'fixed(lambda a: np.cumsum(a,out=a))', 'fixed(lambda a: np.add.accumulate(a,out=a))', 'fixed(lambda a: np.dot(2,a,out=a))', 'fixed(lambda a: np.matmul(np.eye(3,dtype=int),a,out=a))',
    'fixed(lambda a: np.sum(O([a,a]),axis=0,out=a))', 'fixed(lambda a: np.max(O([a,a]),axis=0,out=a))', 'fixed(lambda a: np.mean(O([a,a]),axis=0,out=a))', 'fixed(lambda a: np.var(O([a,a]),axis=0,out=a))',
    # out= of integers: where the partial sums are cast into it depends on the layout
    'halves((2,5000),1)', 'halves((20000,),0)', 'halves((2,10000),1)', 'halves((2,3,3000),(0,2))', 'halves((3,5000),0)', 'halves((3,5000),1,order="F")', 'halves((100,200),0)',
    'halves((100,200),1)', 'halves((100,200),None)', 'halves((9000,2),0)', 'halves((3000,3,2),(0,1))', 'halves((2,5000),1,dtype=float)', 'halves((3,5000),1,dtype=float,order="F")',
    'halves((2,5000),1,initial=0.5)', 'halves((2,5000),1,initial=0,where=np.arange(5000)%3>0)', 'halves((2,5000),1,initial=0,where=np.arange(10000).reshape((2,5000),order="F")%3>0)',
    # dot by a number: BLAS wants the out= it would make, the other products are multiply's
    'np.dot(2,np.array([1,2]),out=np.zeros(2))', 'np.dot(2,np.array([1,2]),out=np.zeros((2,2)))', 'np.dot(2.,[1.,2.],out=np.zeros(2))', "np.dot(2.,[1.,2.],out=np.zeros(2,'f4'))",
    'np.dot(2.,[1.,2.],out=np.zeros(3))', 'np.dot([1,2],2,out=np.zeros(4)[::2])', 'np.dot([1.,2.],2.,out=np.zeros(4)[::2])', 'np.dot(2.5,[1,2],out=np.zeros(2,int))', 'np.dot(2,3,out=np.zeros(1))',
    "np.dot(np.array(2.),np.ones((1,1,2)),out=np.zeros((1,1,2),'f4'))",
]
show(ROWS + ROWS2, dict(O=O, changed=changed, itself=itself, fixed=fixed, halves=halves))
