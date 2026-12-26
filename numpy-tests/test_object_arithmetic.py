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
