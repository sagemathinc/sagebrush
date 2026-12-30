# np.errstate's modes: what "raise" raises, for arrays, reductions, casts, matrix products and NumPy's numbers, and
# what it leaves alone; the message of the other modes. Every line is compared with NumPy's.
import sys
import warnings
import numpy as np

warnings.simplefilter("ignore")
b = np.array([1e308] * 3)
u = np.array([1e-300] * 3)
z = np.array([0.0, 1.0])
i = np.array([np.inf, -np.inf, 1.0])
m = np.full((2, 2), 1e200)
n = np.array([-1.0, 4.0])
f = np.full(3, 1e38, "f4")


def show(label, g):
    try:
        r = repr(g()).replace("\n", " ")
    except Exception as e:
        r = type(e).__name__ + " " + str(e)
    print(label, "|", r)


ASKED = """
b**2
b**2.0
b**np.float64(2)
b**np.array(2.)
b**np.int64(2)
u**2
z**-1
z**-1.0
n**0.5
np.power(b,2)
np.power(z,-1)
np.float64(1e308)**2
2.0**b
np.vdot(b,b)
np.inner(b,b)
np.inner(m,m)
np.dot(m,m)
m@m
b@b
np.tensordot(m,m,1)
np.dot(b,3.0)
np.einsum('i,i',b,b)
np.einsum('ij,jk',m,m)
np.convolve(b,b)
np.correlate(b,b)
np.cumsum(b)
np.cumprod(b)
b.cumsum()
np.cumsum(i)
i.sum()
i.prod()
(i*0+0).prod()
np.array([np.inf,0.]).prod()
np.add.reduce(b)
np.multiply.reduce(b)
np.add.accumulate(b)
np.logaddexp.reduce(b)
np.multiply.outer(b,b)
np.outer(b,b)
np.kron(b,b)
np.multiply.at(b.copy(),[0,0],b[:2])
np.add.at(b.copy(),[0],b[:1])
np.trace(np.full((2,2),1e308))
np.nansum(b)
np.nanprod(b)
np.var(b)
np.std(b)
np.mean(f)
np.average(b,weights=[1,1,1])
np.diff(np.array([-1e308,1e308]))
np.ediff1d(np.array([-1e308,1e308]))
np.gradient(np.array([-1e308,1e308]))
np.cross(b,-b[::-1]*[1,-1,1])
np.interp(0.5,[0,1],[-1e308,1e308])
np.trapezoid(b)
np.polyval([1e308,1e308],10.)
np.linalg.det(m)
np.linalg.solve(m+np.eye(2)*1e200,[1e308,1e308])
np.float32(1e99)
np.array([1e99]).astype('f4')
np.array([1e99],'f4')
np.array(1e99,'f4')
np.asarray([1e99,1.],np.float32)
np.full(2,1e99,'f4')
np.zeros(2,'f4').fill(1e99)
f.__setitem__(0,1e99)
f.__setitem__(slice(0,1),np.array([1e99]))
np.float32(1e-60)
np.array([1e-60],'f4')
np.array([1e-60]).astype('f4')
f*1e99
f*np.float64(1e99)
np.array([np.nan]).astype(int)
np.array([1e99]).astype(int)
np.array([300.]).astype('u1')
np.int64(np.float64(1e10))
np.complex64(1e99)
np.array([1e99+0j]).astype('c8')
-np.int8(-128)
abs(np.int8(-128))
-np.array([-128],'i1')
-np.uint8(1)
-np.int64(-2**63)
np.negative(np.int8(-128))
np.int8(100)+np.int8(100)
np.float64(1)/0
1/np.float64(0)
np.float64(1)//0
np.float64(1)%0
divmod(np.float64(1),0)
divmod(np.array([1.]),0)
np.int64(1)//0
np.array([1])//0
np.array([1])%0
np.array([1])/0
np.array([0])/0
np.log(0)
np.log(np.float64(-1))
np.sqrt(-1)
np.arcsin(2)
np.where(z>0,1/z,0)
np.cov(b)
np.corrcoef([1.,1.],[1.,2.])
np.median(np.array([1e308,1e308]))
np.percentile(b,50)
np.fft.fft(b)
np.isclose(np.nan,1)
np.allclose(np.inf,1)
np.nanmean([np.nan])
np.nanmax([1.,np.nan])
np.nanstd([1.,np.nan])
np.nanvar([np.nan])
np.maximum(np.nan,1)
np.array([np.nan])<1
np.sort([np.nan,1])
np.array([np.nan,1]).max()
np.cbrt(np.inf)
np.sinc(np.array([0.,1.]))
np.hypot(1e308,1e308)
np.round(1.5e308,-1)
np.round(np.array([1e308]),5)
np.angle(0j)
np.abs(1e200+1e200j)
np.reciprocal(0.)
np.reciprocal(0)
np.exp(np.array([1000.,1.]),where=[False,True],out=np.zeros(2))
np.linalg.lstsq(np.eye(2),np.ones(2))[0]
np.linalg.svd(np.eye(2))[1]
np.linalg.eigh(np.eye(2))[0]
np.linalg.pinv(np.zeros((2,2)))
np.linalg.cond(np.zeros((2,2)))
np.spacing(1.)
np.logspace(300,400,2)
np.geomspace(1,1000,4)
np.array2string(b)
str(np.array([1e-310,1.]))
str(np.array([np.inf,np.nan,0.]))
"""
for mode in ("raise", "ignore"):
    with np.errstate(all=mode):
        for line in ASKED.strip().split("\n"):
            if mode == "ignore" and line == "np.reciprocal(0)":
                continue  # (its value differs)
            show(mode + " " + line, lambda: eval(line))

# every operator on pairs of ordinary and extreme numbers, as NumPy's numbers and as arrays, one kind of error at a time
VALUES = {np.float64: [0.0, 1.0, -2.5, 1e300, 1e-300, np.inf, np.nan], np.float32: [0.0, 1.0, -2.5, 1e38, 1e-30, np.inf, np.nan],
          np.complex128: [0, 1j, 1e-300, complex(np.inf, 0)], np.int64: [0, 1, -1, -7], np.int8: [0, -1, 100, -128], np.uint8: [0, 1, 200]}
OPS = {"+": lambda x, y: x + y, "-": lambda x, y: x - y, "*": lambda x, y: x * y, "/": lambda x, y: x / y,
       "//": lambda x, y: x // y, "%": lambda x, y: x % y, "divmod": divmod}
for kind in ("divide", "over", "under", "invalid"):
    with np.errstate(all="ignore"), np.errstate(**{kind: "raise"}):
        for ty, vals in VALUES.items():
            for op, g in OPS.items():
                if ty is np.complex128 and op in ("//", "%", "divmod"):
                    continue
                got = []
                for x in vals:
                    for y in vals:
                        for p, q in ((ty(x), ty(y)), (np.array([x], ty), np.array([y], ty)), (np.array([x], ty), ty(y))):
                            try:
                                g(p, q)
                                got.append("-")
                            except FloatingPointError as e:
                                got.append(str(e).split(" in ")[-1])
                print(kind, ty.__name__, op, " ".join(got))

# where= leaves the other elements out; an error is raised after the result is stored
with np.errstate(all="raise"):
    show("where", lambda: np.divide([1.0, 2.0], [0.0, 1.0], out=np.zeros(2), where=[False, True]))
    show("where hit", lambda: np.divide([1.0, 2.0], [0.0, 1.0], out=np.zeros(2), where=[True, False]))
    for op in ("x /= 0", "x *= 1e300", "x -= x * np.inf", "x **= 2", "x //= 0", "x %= 0", "x += 1e308"):
        space = {"x": np.array([1.0, 1e300]), "np": np}
        try:
            exec(op, space)
            print(op, space["x"])
        except FloatingPointError as e:
            print(op, e, space["x"])

# the modes that need a function or a file which was not given, and nested blocks
for mode in ("call", "log"):
    for kind, g in (("divide", lambda: np.array([1.0]) / 0), ("invalid", lambda: np.float64(0) / 0), ("over", lambda: b * 10)):
        with np.errstate(**{kind: mode}):
            show(mode + " " + kind, g)
with np.errstate(divide="raise"):
    with np.errstate(divide="ignore"):
        show("inner", lambda: np.array([1.0]) / 0)
    show("outer", lambda: np.array([1.0]) / 0)
show("after", lambda: np.array([1.0]) / 0)
print(np.geterr())


@np.errstate(all="raise")
def decorated(x):
    return x / 0


show("decorated", lambda: decorated(np.float64(1)))
show("decorated array", lambda: decorated(z))

# each cast's overflow reported once
import warnings
big = np.array([1e39])
with np.errstate(over="warn", invalid="raise"):
    for f in (lambda: big.astype("f4"), lambda: big.astype("c8"), lambda: np.array(big, "f4"), lambda: np.asarray(big, "f4"),
              lambda: np.float64(1e39).astype("f4"), lambda: np.array(big, "f4", ndmin=2), lambda: np.array([big, big], "f4"),
              lambda: np.add(big, big, dtype="f4", casting="unsafe"), lambda: np.sqrt(big, dtype="f4", casting="unsafe"),
              lambda: np.zeros(1, "f4").__setitem__(slice(None), big), lambda: np.full(2, big, "f4"), lambda: np.float32(1e39)):
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            f()
        print(len(w), *sorted({str(x.message) for x in w}))

# a comparison given its loop, and an in-place operation by a flat iterator over the same array: no error, no other failure
u = np.array([1, 2, 3], np.uint8)
n = np.array([-1, 2])
with np.errstate(over="raise", divide="raise", invalid="raise"):
    print(np.equal(-2, u, dtype=bool), np.less(u, 300, dtype=bool), np.isnan(n, signature="L->?", casting="unsafe"),
          np.less(n, 1, signature="LL->?", casting="unsafe"))
    for view in (lambda a: a[::-1], lambda a: a, lambda a: a[1:2]):
        a = np.array([3, 1, 2, 5])
        a %= view(a).flat
        print(a)
        a = np.array([3, 1, 2, 5])
        a //= view(a).flat
        print(a)

# operations with their own report, or without a floating-point one, while errors are watched
with np.errstate(over="warn", divide="raise", invalid="raise"):
    for f in (lambda: np.arange(np.uint8(3), np.uint8(1), None), lambda: np.heaviside(np.zeros(1, "f4"), 1e40),
              lambda: np.array(["1e300"], np.float32), lambda: np.geomspace(1, 1e308, 3, dtype="f4"),
              lambda: np.nextafter(np.float32(3.4028235e38), np.float32(np.inf)), lambda: np.add(3, 2**53 + 1, signature="ll->l")):
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            r = f()
        print(np.asarray(r)[-1:] if np.ndim(r) else r, len(w), *sorted({str(x.message) for x in w}))
    s = np.array(["a", "b"], "<U4")
    s += ["x", "y"]
    print(s)
    a = np.array([1, 2, 3, 4])
    for view in (lambda: a, lambda: a[::-1], lambda: a.copy()):
        a[:] = 1, 2, 3, 4
        a %= type("Like", (), {"__array__": lambda self, dtype=None, copy=None: view()})()
        print(a)

# a cast to integers, and divmod of 64-bit integers
with np.errstate(all="raise", under="ignore"):
    for f in (lambda: np.add(np.array([1e30]), 0, dtype="i8", casting="unsafe"),
              lambda: np.negative(np.array([np.nan]), dtype="i4", casting="unsafe"),
              lambda: divmod(np.uint64(2**64 - 1), 0), lambda: divmod(np.uint64(2**64 - 1), np.uint64(7)),
              lambda: divmod(5, np.uint64(2**64 - 1)), lambda: divmod(np.int64(2**62 + 1), 0)):
        try:
            print(f())
        except FloatingPointError as e:
            print("FloatingPointError:", e)

# a Python number too large for float32 or complex64, and complex powers with an infinite or NaN exponent
one, half = np.float32(1), np.complex64(.5)
with np.errstate(over="warn", invalid="warn", divide="raise"):
    for f in (lambda: one * 1e39, lambda: 1 / one / 1e39, lambda: np.multiply(one, 1e39), lambda: one - 1e39j, lambda: half * 1e39,
              lambda: half * 1e39j, lambda: 1e39 * half, lambda: half + 1e39, lambda: half + (1 << 200), lambda: one * 3e38,
              lambda: np.ones(2, "F") + (1 << 200), lambda: np.ones(2, "F") * 1e39, lambda: np.complex64(1+1j) ** 1e100j,
              lambda: one * np.inf, lambda: np.float64(1) * 1e39):
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            f()
        print([str(x.message) for x in w])
inf, nan = np.inf, np.nan
with np.errstate(all="ignore", invalid="raise"):
    for z in 0, 1, -1, .5, 1+1j, .6+.8j, 3j, complex(1, inf):
        for y in inf, -inf, complex(0, inf), complex(1, -inf), complex(-inf, 1), nan, complex(1, nan), 2, -1:
            for f in (lambda: np.complex128(z) ** np.complex128(y), lambda: np.array([z] * 2, "F") ** np.array([y] * 2, "F")):
                try:
                    f()
                    print(z, y, "quiet")
                except FloatingPointError as e:
                    print(z, y, e)

# Which errors each line reports: for one kind of error at a time, what "raise" raises. H overflows when it is added to
# itself, t is lost when it is squared, z is a subnormal number
H, t, z = 1e308, 1e-200, 1e-320
f4 = np.float32
B, C, J = np.full((3, 3), 1e99), np.ones((3, 3)), np.array([0, 1])


def A(name, x, **kw):
    return getattr(np, name).accumulate(x, out=np.zeros(np.shape(x), "f4"), **kw)


class Asked:
    """an array-like that counts how often it is asked for its array"""

    def __init__(self, v):
        self.v, self.n = v, 0

    def __array__(self, dtype=None, copy=None):
        self.n += 1
        return np.array(self.v, dtype)


def kinds(line, space=None):
    got = []
    for kind in ("divide", "over", "under", "invalid"):
        with np.errstate(all="ignore"), np.errstate(**{kind: "raise"}):
            try:
                eval(line, globals(), space)
            except FloatingPointError as e:
                got.append(str(e))
            except Exception as e:
                got.append(type(e).__name__)
    return got


for line in """
np.dot([t,1.],[t,1.])
np.array([[t,1.],[1.,1.]])@np.array([[t,1.],[1.,1.]])
np.dot([t],[t])
np.dot([t,t],2.)
np.dot([t,t],t)
np.dot([t,t],[[t],[t]])
np.array([[t]])@np.array([[t]])
np.matmul([H],[2.])
np.matmul([0.],[np.inf])
np.matmul([np.nan],[np.inf])
np.dot([H,np.inf],[2.,1.])
np.dot([H,np.nan],[2.,1.])
np.inner([t],[t])
np.vdot([t],[t])
np.outer([t],[t])
np.einsum('i,i',[t],[t])
np.einsum('i,i',[t,1.],[t,1.])
np.einsum('i,i->i',[t],[t])
np.einsum('ij,jk',np.full((2,2),t),np.full((2,2),t))
np.einsum('i,i,i',[H],[H],[t])
np.tensordot([t],[t],1)
np.kron([t],[t])
np.convolve([t],[t])
np.convolve([t,1],[t,1])
np.correlate([t],[t])
np.linalg.det([[t,0.],[0.,t]])
np.linalg.det([[t,1.],[1.,1.]])
np.linalg.det([[1.,2.],[2.,4.]])
np.linalg.det([[np.inf,1.],[1.,1.]])
np.linalg.det([[np.nan,1.],[1.,1.]])
np.linalg.det(np.eye(3)*1e-110)
np.linalg.det(np.eye(3)*z)
np.linalg.det([[t]])
np.linalg.det([[z]])
np.linalg.slogdet([[t,0.],[0.,t]])
np.linalg.slogdet([[1.,1.],[1.,1.]])
np.linalg.norm([t,t],3)
np.linalg.norm([H,H],1)
np.linalg.norm([t,t],1)
np.linalg.inv([[H,0.],[0.,H]])
np.linalg.inv([[z]])
np.linalg.inv([[t,0.],[0.,t]])
np.linalg.solve([[t]],[t])
np.linalg.solve([[H]],[t])
np.linalg.solve([[t]],[H])
np.linalg.cond([[1e200,0.],[0.,1e-200]])
np.linalg.cond([[1.,0.],[0.,0.]])
np.linalg.cond(np.zeros((2,2)))
np.linalg.cond([[1e200,0.],[0.,1e-200]],-2)
np.linalg.pinv([[1e308]])
np.linalg.pinv([[1e-310]])
np.linalg.pinv(np.array([[1e38]],'f4'))
np.linalg.pinv(np.zeros((2,2)))
np.linalg.pinv([[1e308,0.],[0.,1.]])
np.linalg.matrix_power(np.array([[t]]),2)
np.fft.fft([z,z,z])
np.fft.fft([H,H,H])
np.fft.fft([t,t,t])
np.fft.ifft([z,z,z])
np.var([1e200,-1e200])
np.std([1e200,-1e200])
np.var([np.inf])
np.var([np.nan])
np.var([H,H,H])
np.var([t,-t])
np.var([t,0.])
np.var(np.array([1e30,-1e30],'f4'))
np.var([1e200j,-1e200j])
np.var([[1e200,-1e200],[1.,2.]],axis=1)
np.var([t+0j,0])
np.var([1.],ddof=1)
np.std([1.,2.],ddof=2)
np.var([1e200,-1e200],out=np.array(0.))
np.mean([H,H])
np.mean([z,z,z])
np.mean([np.inf,-np.inf])
np.mean([H,H,H,H],out=np.array(0.))
np.mean(np.array([[H,H],[1.,1.]]),axis=1)
np.nanmean([H,H])
np.nanmean([z,z,z])
np.nanvar([1e200,-1e200])
np.nanvar([t,0])
np.nanstd([t,0])
np.nanprod([t,t])
np.ptp([H,-H])
np.average([H,H])
np.median([H,H])
np.median([z,2*z])
np.median([np.inf,-np.inf])
np.percentile([1.,2.],t)
np.quantile([z,1.],.5)
np.cov([t,0.])
np.isclose(H,-H)
np.isclose(np.float64(H),-H)
np.isclose([H],[-H])
np.isclose(0.,1e-320)
np.isclose([0.],[1e-320])
np.isclose(np.array(H),-H)
np.isclose(np.inf,np.inf)
np.isclose([np.inf],[np.inf])
np.isclose([np.inf],[1.])
np.allclose([H],[-H])
np.allclose([0.],[z])
np.isclose(np.float32(3e38),np.float32(-3e38))
np.isclose(1e-320,0)
np.isclose(np.float64(0),np.float64(z))
np.interp(.5,[0,1],[z,z*2])
np.interp(2,[0,1],[1,2])
np.gradient([t,2*t],t)
np.diff([H,-H])
np.trapezoid([H,H],dx=H)
np.sinc(t)
np.sinc([1e308])
np.nan_to_num([np.nan,H])
np.clip([H],0,1)
np.round([z],320)
np.round([1.5],2)
np.round(z,3)
np.round([H],3)
np.round([H],-3)
np.round([H],308)
np.around([1.],400)
np.linspace(0,z,3)
np.linspace(0,H,3)
np.logspace(-400,1,3)
np.arange(0,z,z/2)
np.angle([0j])
np.angle(1e-320+1j)
np.real_if_close([1+1e-320j])
np.vander([t],3)
np.poly([t,t])
np.polydiv([1.],[z])
np.polymul([t],[t])
np.heaviside([np.nan],1.)
np.trace([[H,0],[0,H]])
np.cross([t,t,t],[t,t,1.])
np.corrcoef([1.,1.],[1.,2.])
np.corrcoef([t,0],[0,1.])
np.add(C,B,dtype='f4')
np.add(C[0],B[0],dtype='f4')
np.add(np.ones(8192),np.full(8192,1e99),dtype='f4')
np.add(np.ones(8193),np.full(8193,1e99),dtype='f4')
np.add(np.ones(8193),1e99,dtype='f4')
np.add(np.ones(8193),np.float64(1e99),dtype='f4')
np.add(C,B[0],dtype='f4')
np.add(np.ones(9000),np.full(9000,np.nan),dtype='i4',casting='unsafe')
np.add(np.ones(90),np.full(90,np.nan),dtype='i4',casting='unsafe')
np.divide.at(np.ones(3),J,0.)
np.divide.at(np.ones(3),1,0.)
np.divide.at(np.ones(3),[True,False,True],0.)
np.divide.at(np.ones(3),slice(0,2),0.)
np.divide.at(np.ones((3,3)),J,0.)
np.divide.at(np.ones((3,3)),(I,J),0.)
np.divide.at(np.ones(3),(J,),0.)
np.divide.at(np.ones(3),J,0)
np.divide.at(np.ones(3),J,np.zeros(1))
np.divide.at(np.ones(3),J,np.zeros(2))
np.divide.at(np.ones(3),J.astype('i4'),np.zeros(2))
np.divide.at(np.ones(3),[[0,1]],np.zeros(2))
np.divide.at(np.ones(3)[::-1],I,np.zeros(2))
np.divide.at(np.ones(3,'f4'),J,np.zeros(2,'f4'))
np.divide.at(np.ones(3,'f4'),J,np.zeros(2,'i4'))
np.multiply.at(np.full(3,H+0j),J,np.full(2,H+0j))
np.floor_divide.at(np.ones(3,'i4'),J,np.zeros(2,'i4'))
np.floor_divide.at(np.ones(3),J,0.)
np.remainder.at(np.ones(3),J,0.)
np.remainder.at(np.ones(3,int),J,0)
np.power.at(np.zeros(3),J,-1.)
np.power.at(np.full(3,H),J,2.)
np.add.at(np.full(3,H),J,H)
np.subtract.at(np.full(3,H),J,-H)
np.hypot.at(np.full(3,H),J,1.7e308)
np.log.at(np.zeros(3),J)
np.reciprocal.at(np.zeros(3),J)
np.multiply.at(np.full(3,t),J,t)
np.add.at(np.full(3,3e38,'f4'),J,f4(3e38))
np.add.at(np.full(3,3e38,'f4'),J,3e38)
np.array([np.float64(1e99)]*2,'f4')
np.array([1e99]*2,'f4')
np.dot([H,1.],[10.,1.])
np.dot(H,10.)
np.dot(np.array(H),[10.,1])
np.dot([[H,1.]],10.)
np.dot([[H]],[[10.]])
np.dot(np.ones((2,2,2))*H,np.ones(2)*10)
np.dot(np.ones((2,2,2))*H,np.ones((2,2))*10)
np.tensordot(np.ones((2,2,2))*H,np.ones((2,2))*10,1)
np.vdot([np.inf],[0.])
np.inner(np.ones((2,2))*H,[10.,1])
np.divide.accumulate([1.,0.],out=np.zeros(2,'f4'))
np.divide.accumulate([1.,0.,2.],out=np.zeros(3,'f4'))
np.divide.accumulate([1.,0.],out=np.zeros(2))
np.divide.accumulate([1.,0.],dtype='f4')
np.divide.accumulate([1.,2.,0.],out=np.zeros(3,'f4'))
np.divide.accumulate(np.array([1,0]))
np.divide.accumulate(np.array([1,0]),out=np.zeros(2))
np.divide.accumulate(np.array([1.,0.],'f4'),out=np.zeros(2))
np.divide.accumulate([[1.,0.]],axis=1)
np.divide.accumulate([[1.,0.]],axis=1,out=np.zeros((1,2),'f4'))
np.subtract.accumulate([H,-H],out=np.zeros(2,'f4'))
np.add.accumulate([H,H],out=np.zeros(2,'f4'))
np.multiply.accumulate([1.,H,H],out=np.zeros(3,'f4'))
np.multiply.accumulate([1.,H,0.],out=np.zeros(3,'f4'))
np.power.accumulate([10.,1000.],out=np.zeros(2,'f4'))
np.cumsum(np.array([H,H]),dtype='c8')
np.cumsum(np.array([H,H]),dtype='c16')
np.cumsum(np.array([1,2]),dtype='f4')
np.cumsum(np.array([H,np.nan,H]))
np.cumsum(np.array([H,H],'f8')[::-1])
np.cumsum(np.full((2,2),H),axis=0)
np.cumsum(np.full((2,2),H))
np.cumsum(np.full((2,1),H),axis=1)
np.cumsum(H)
np.cumsum(1e99,dtype='f4')
np.cumprod(np.full((2,2),t),axis=1)
np.prod(np.full((2,2),t),axis=(0,1))
np.prod(np.full((2,2),t),axis=(0,1),where=[[True,False],[False,False]])
np.prod(np.full((2,2),t),axis=0,keepdims=True)
np.prod(np.full((2,2),1e99),dtype='f4',where=[[False,True],[False,False]])
np.prod(np.array([1e99,1.]),dtype='f4',where=[False,True])
np.sum(np.array([1e99,1.]),dtype='f4',where=[False,True])
np.sum(np.array([1e99,1.]),dtype='c8')
np.prod(np.array([1e99,1.]),dtype='c8')
np.sum(np.array([H,H]),where=[True,False])
np.sum(np.array([H,H,1.]),where=[True,True,False])
np.sum(np.full((3,20),H),axis=1)
np.sum(np.full((3,20),H),axis=0)
np.sum(np.r_[np.full(10,H),np.inf])
np.sum(np.r_[np.inf,np.full(10,H)])
np.sum(np.r_[H,np.ones(20),np.inf,H])
np.sum(np.r_[np.inf,np.zeros(20),H,H])
np.sum(np.r_[H,np.zeros(7),H,-np.inf])
np.sum(np.r_[H,np.zeros(6),H,-np.inf])
np.sum(np.array([H,H,np.inf]).reshape(3,1),axis=0)
np.sum(np.array([H,H,np.inf]).reshape(3,1)*[[1.,1.]],axis=0)
np.array([H,H]).sum()
np.array([H,H]).prod()
np.array([H,H]).mean()
np.array([[1e200,-1e200]]).var(axis=1)
np.array([H,H]).cumsum()
np.array([1e200,1e200]).dot([1e200,1.])
np.float64(H).sum()
np.multiply.reduce(np.array([H,H]),initial=0.)
np.multiply.reduce(np.array([H,H]),initial=np.inf)
np.multiply.reduce(np.array([H,H]),initial=1e-300)
np.prod(H,initial=10.)
np.prod(np.array(H),initial=10.)
np.sum(np.array(H),initial=H)
np.prod(np.array([],float),initial=1e99,dtype='f4')
np.prod(np.array([2.],'f4'),initial=1e99)
np.sum(np.array([2.],'f4'),initial=1e99)
np.multiply.reduce(np.array([2.],'f4'),initial=np.float64(1e99))
np.fmax.reduce(np.array([1.,1e99]),dtype='f4')
np.fmax.reduce(np.array([1e99,1]),dtype='f4')
np.maximum.reduce(np.array([[1.,1e99],[1e99,1.]]),dtype='f4',axis=1)
np.maximum.reduce(np.array([[1.,1e99],[1,1.]]),dtype='f4',axis=0)
np.maximum.reduce(np.array([[1.,1e99],[1,1.]]),dtype='f4',axis=(0,1))
np.maximum.accumulate(np.array([1.,1e99]),dtype='f4')
np.minimum.reduce(np.array([1.,1e99]),dtype='f4',initial=1.)
np.divide.reduce(np.array([1.,2.,1e99]),dtype='f4')
np.max(np.array([1.,1e99]),out=np.array(0,'f4'))
np.min(np.array([1.,1e99]),out=np.array(0,'f4'))
np.array([1.,1e99]).astype('f4',casting='unsafe')
np.array([1e99+1e-99j]).astype('c8')
np.array([1+1e-99j]).astype('c8')
np.array([1e-99+1j]).astype('f4')
np.concatenate([np.array([1e99]),np.array([1.])],dtype='f4',casting='unsafe')
np.concatenate([np.array([1e99]),np.array([1.])],out=np.zeros(2,'f4'))
np.stack([np.array([1e99])],dtype='f4',casting='unsafe')
np.where([True],np.array([1e99]),f4(1))
np.zeros(2,'f4').flat.__setitem__(slice(None),np.array([1e99]))
np.clip(np.array([1.],'f4'),0,1e99)
np.clip(np.array([1e99]),0,1,out=np.zeros(1,'f4'))
np.real_if_close(np.array([1e99]))
np.nan_to_num(np.array([np.inf],'f4'))
np.arange(0,1e99,5e98,dtype='f4')
np.mean(np.full(3,1e99),dtype='f4')
np.float32(1e99)
np.float32('1e99')
np.float32(10**60)
np.float32(np.float64(1e99))
np.array(10**60,'f4')
np.array(['1e99'],'f4')
np.array(['1e99']).astype('f4')
np.array([None,1e99]).astype('f4')
np.array([1e99],object).astype('f4')
np.complex64(1e99+1e99j)
np.complex64(np.complex128(1e99))
f4(1)*np.float64(1e99)
f4(3e38)*f4(3e38)
f4(3e38)*10
f4(3e38)*np.array([10.],'f4')
f4(1)+np.array([1e99])
f4(1)**np.float64(3)
-np.array([H])
abs(np.array([-H]))
np.array([H])-np.array([-H])
np.array([H])//1e-300
np.array([1.])//1e-320
np.array([1.])//np.inf
np.array([1.])%np.inf
np.array([np.inf])%1.
np.array([np.inf])//1.
np.array([-1.])//np.inf
divmod(np.array([np.inf]),1.)
divmod(np.array([1.]),np.inf)
divmod(np.float64(np.inf),1.)
A('add',[1.,1e99])
A('add',[1e99,1.])
A('add',[1e99,H,H])
A('add',[1.,H,H])
A('add',[1.,2.,3.,1e99])
A('multiply',[1.,1e-99])
A('multiply',[1e-99,1.])
A('multiply',[1.,t,t])
A('divide',[1e99,0.])
A('divide',[1.,2.,3.,0.])
A('add',[[1.,1e99],[1.,1.]],axis=0)
A('add',[[1.,1.],[1.,1e99]],axis=0)
A('add',[[1.,1.],[1.,1e99]],axis=1)
A('add',[[1.,1.],[1e99,1]],axis=1)
A('add',np.r_[np.ones(20000),1e99])
A('add',np.r_[np.ones(20000),H,H])
np.cumsum([1.,1e99],out=np.zeros(2,'f4'))
np.cumsum([1.,H,H],out=np.zeros(3,'f4'))
np.cumsum([1e99,H,H],out=np.zeros(3,'f4'))
np.cumprod([1.,H,H],out=np.zeros(3,'f4'))
np.cumsum([1.,1e99],dtype='f8',out=np.zeros(2,'f4'))
np.add.accumulate([1.,1e99],dtype='f8',out=np.zeros(2,'f4'))
np.add.accumulate([1.,1e99],dtype='f4',out=np.zeros(2,'f4'))
np.add.accumulate([1.,1e99],dtype='f4',out=np.zeros(2))
np.minimum.reduce(np.array([1e99,1.]),dtype='f4',initial=1.)
np.maximum.reduce(np.array([1.,1e99]),dtype='f4',initial=1.)
np.minimum.reduce(np.array([1.,1e99]),dtype='f4')
np.minimum.reduce(np.array([1.,1e99]),dtype='f4',initial=1e99)
np.add.reduce(np.array([1.,1e99]),dtype='f4',initial=1.)
np.add.reduce(np.array([1.,1e99]),dtype='f4',initial=1e99)
np.add.reduce(np.array([1.,1e99]),dtype='f4',initial=np.float64(1e-99))
np.add.reduce(np.array([1.,2.]),dtype='f4',initial=np.float64(1e-99))
np.add.reduce(np.array([1.,2.]),dtype='f4',initial=1e-99)
np.multiply.reduce(np.ones(2,'c8'),initial=1e99)
np.max(np.ones(2,'f4'),initial=1e99)
np.max(np.ones(2,'f4'),initial=np.inf)
np.maximum.reduce(np.array([1.,1e99,1.]*9),dtype='f4')
np.maximum.reduce(np.array([1.,np.nan,1e99]*9),dtype='f4')
np.fmax.reduce(np.array([1.,1e99,1.]*9),dtype='f4')
np.dot(np.array([H,1]),10.)
np.dot(10.,np.array([H,1]))
np.dot(np.array([t,1]),t)
np.dot(np.array([[t,1]]),t)
np.dot(np.array([[t,1],[t,t]]),t)
np.dot(np.array([[H,1],[t,t]]),H)
np.dot(np.inf,0.)
np.dot(np.array([H+0j,1]),10.)
np.dot(np.array([1,2]),0)
np.dot([[np.inf]],[[0.]])
np.dot([np.inf],[0.])
np.dot([[np.inf]],[0.])
np.dot([[np.inf]],[1.])
np.dot([[np.inf]],[[1.]])
np.divide.at(np.ones((3,1)),J,0.)
np.maximum.at(np.ones(3),J,np.nan)
np.divide.at(np.ones(3,complex),J,0.)
np.divide.at(np.ones(3,complex),J,np.zeros(2,complex))
np.add.at(np.full(3,H+0j),J,H)
np.add.at(np.full(3,H+0j),J,np.full(2,H+0j))
np.divide.at(np.ones(3),np.array(1),0.)
np.divide.at(np.ones(3),-1,0.)
np.divide.at(np.ones(3),(1,),0.)
np.divide.at(np.ones(3),np.array([True,False,True]),0.)
np.divide.at(np.ones(3),...,0.)
np.divide.at(np.ones(3),None,0.)
np.divide.at(np.ones(3),J,False)
np.divide.at(np.ones(3),J,f4(0))
np.divide.at(np.ones(3),[[0,1],[1,0]],np.zeros(2))
np.divide.at(np.ones(3),[[0,1],[1,0]],0.)
np.divide.at(np.ones(3),J.astype('u1'),0.)
np.floor_divide.at(np.ones(3,int),J,0)
np.floor_divide.at(np.ones(3,'i4'),J,0)
np.floor_divide.at(np.ones(3,'i4'),J,np.zeros(2,int))
np.floor_divide.at(np.full(3,np.inf),J,1.)
np.floor_divide.at(np.ones(3,'f4'),J,np.zeros(2,'f4'))
np.floor_divide.at(np.ones(3,'f4'),J,0.)
np.divide.at(np.array(1.),(),0.)
np.multiply.at(np.full(3,H,'f8'),J,np.full(2,H,'f8')[::-1])
np.maximum.at(np.full(3,nan),J,1.)
np.maximum.at(np.full(3,1.),J,nan)
np.minimum.at(np.full(3,nan),J,1.)
np.fmax.at(np.full(3,nan),J,1.)
np.fmax.at(np.full(3,1.),J,nan)
np.fmin.at(np.full(3,1.),J,nan)
np.fmin.at(np.full(3,1.),J,np.full(2,nan))
np.maximum.at(np.full(3,1.,'f4'),J,np.full(2,nan,'f4'))
np.maximum.at(np.full(3,1.,'f4'),J,nan)
np.maximum.at(np.full(3,nan),J,nan)
np.fmax.at(np.full(3,nan),J,nan)
np.maximum.at(np.full((3,3),1.),J,nan)
np.maximum.at(np.full(3,1.),slice(0,2),nan)
np.maximum.at(np.full(3,1+0j),J,nan)
np.maximum([1.],[nan])
np.maximum(1.,nan)
np.fmax([1.],[nan])
np.fmax([1.]*20,[nan]*20)
np.maximum(np.ones(9)[::2],np.full(5,nan))
np.maximum([1+0j],[nan])
np.maximum.reduce([1.,nan])
np.array([1.])<np.array([nan])
np.array([1.])==np.array([nan])
np.array([1.+0j])<np.array([nan])
np.sign([nan])
np.array([1e99,1e99],'f4')
np.array([1e99,1e99],object).astype('f4')
np.array([1e-99,1e-99],object).astype('f4')
np.array([np.float64(1e-99)],object).astype('f4')
np.array([1e99],'c8')
np.array([1e-99],'c8')
np.array([np.complex128(1e-99)],'c8')
np.full(3,1e99,'c8')
np.full(3,1e-99,'c8')
np.full(3,[1e-99,1,1],'f4')
np.full(3,np.array(1e-99),'f4')
np.zeros(3,'f4').__setitem__([0,1],1e-99)
np.zeros(3,'f4').__setitem__([0,1],1e99)
np.zeros(3,'f4').__setitem__([0,1],[1e99,1.])
np.zeros(3,'f4').__setitem__([],1e99)
np.zeros(3,'f4').__setitem__(0,1e99)
np.zeros(3,'f4').__setitem__(0,1e-99)
np.zeros(3,'f4').__setitem__(0,np.float64(1e-99))
np.zeros(3,'f4').__setitem__(0,np.array(1e-99))
np.zeros(3,'f4').__setitem__(slice(1),np.float64(1e-99))
np.zeros(3,'f4').__setitem__(slice(1),np.array(1e-99))
np.zeros(3,'f4').fill(np.float64(1e-99))
np.zeros(3,'c8').__setitem__(slice(None),1e99j)
np.zeros((2,2),'f4').__setitem__(slice(None),[[1e99,1],[1,1]])
np.array(1e-99).astype('f4')
np.asarray(1e-99).astype('f4')
np.array(1e99,'f4',ndmin=2)
np.array([np.float64(1e-99)],'f4',ndmin=2)
np.array([1.,2.],'f4')*1e-99
np.array([1.,2.],'f4')*1e99
np.array([1.,2.],'f4')*np.float64(1e-99)
np.array([1.,2.],'f4')+np.array(1e-99)
np.array([1.,2.],'c8')*1e-99
np.array([1.,2.],'c8')*1e99
np.multiply(np.array([1.,2.],'f4'),1e-99)
np.multiply(np.array([1.,2.],'f4'),1e99)
np.multiply(np.array([1.,2.]),1e99,dtype='f4')
np.multiply(np.array([1.,2.]),1e-99,dtype='f4')
np.multiply(np.array([1.,2.]),np.float64(1e-99),dtype='f4')
np.multiply(np.ones((2,2)),1e99,dtype='f4')
np.multiply(np.ones((2,2)),np.full((2,2),1e99),out=np.zeros((2,2),'f4'))
np.logaddexp(f4(3e38),f4(-3e38))
np.exp(f4(1e-40))
np.sin(np.array([1e-30,1.],'f4'))
np.cos(np.array([0.,1.],'f4'))
np.linalg.det([[nan,1],[1,1]])
np.linalg.inv([[t,0],[0,t]])
np.linalg.inv([[1e-310]])
np.linalg.solve([[1e-310]],[1.])
np.linalg.matrix_power(np.array([[H]]),2)
np.linalg.norm([H,H],3)
np.cov([H,-H,H])
np.corrcoef([1.,2],[1.,1])
np.trapezoid([H,H])
np.gradient([H,-H,H])
np.convolve([H],[H])
np.interp(1.5,[1.,2.],[H,-H])
np.polyval([H,H],10.)
np.cross([H,0,0],[0,H,0])
np.kron([H],[H])
np.outer([H],[H])
np.einsum('i,i',[H],[H])
np.nansum([H,H])
np.nanmean([nan])
np.nanprod([H,H])
np.hypot(H,1.7e308)
np.sinc([1e-320])
np.std([H,-H])
np.logspace(0,400,2)
np.geomspace(1,H,3)
np.vander([H],3)
np.linalg.det([[nan]])
np.linalg.det([[1,nan],[1,1]])
np.linalg.det([[1,1],[nan,1]])
np.linalg.det([[1,1],[1,nan]])
np.linalg.det([[nan,nan],[nan,nan]])
np.linalg.det([[1,0,0],[0,nan,0],[0,0,1]])
np.linalg.det([[1,0,0],[0,1,0],[0,0,nan]])
np.linalg.det([[inf,1],[1,1]])
np.linalg.det([[inf]])
np.linalg.det([[1,inf],[1,1]])
np.linalg.det(np.array([[nan,1],[1,1]],'f4'))
np.linalg.slogdet([[nan,1],[1,1]])
np.linalg.inv([[H]])
np.linalg.inv([[H,1],[1,H]])
np.linalg.det([[H]])
np.linalg.det([[1e-310]])
np.linalg.det([[1e-160,0],[0,1e-160]])
np.linalg.det([[1e-160,0],[0,1e-140]])
np.linalg.det([[1e160,0],[0,1e160]])
np.linalg.det([[0.,0.],[0.,0.]])
np.linalg.det(np.array([[1e-30,0],[0,1e-30]],'f4'))
np.linalg.det(np.array([[1e30,0],[0,1e30]],'f4'))
np.linalg.matrix_rank([[H,0],[0,H]])
np.linalg.cond([[H,0],[0,t]])
np.linalg.multi_dot([[[H]],[[H]],[[1.]]])
np.full(2,H)*np.ones(2)*H
-np.full(2,H)*H
H*(np.full(2,H)*np.ones(2))
(np.ones(2)+1)/(np.ones(2)-1)
(np.full(2,H)*np.ones(2))-(np.full(2,-H)*np.ones(2))
np.add(np.full(8193,1e-99),1e99,dtype='f4')
np.add(np.ones((2,2)),1e-99,dtype='f4')
np.add(np.ones((2,2)),np.float64(1e-99),dtype='f4')
np.add(np.ones((2,2)),np.full(2,1e-99),dtype='f4',out=np.zeros((2,2)))
np.add(np.ones((2,2)),np.full(2,1e99),signature='ff->f')
np.ptp([[H,-H]],axis=1)
np.hypot(np.ones((2,2)),1e99,dtype='f4')
np.divide([[1.,1.]],[[0.,1e99]],dtype='f4')
""".strip().split("\n"):
    print(line, "|", *kinds(line), sep=" ; ")

# the same for functions of one and of two numbers, as NumPy's numbers and as arrays, of ordinary and extreme values.
# (A small x whose sine, tangent, logarithm and so on is x itself is left out: NumPy reports it or not by the processor)
NUMBERS = {"f8": [0., 1., -2.5, 700., -745., H, t, -t, 1e-154, 1e-310, 5e-324, inf, nan],
           "f4": [0., 1., -2.5, 88., 3e38, 1e20, 1e-20, -1e-30, 1e-40, 1e-45, inf, nan]}
for ty, values in NUMBERS.items():
    for name in ("negative absolute sign square sqrt exp exp2 log log2 log10 cosh degrees radians reciprocal floor rint").split():
        got = []
        for v in np.array(values, ty):
            for x in v, np.array(v), np.full(3, v):
                got.append("".join(e.split()[0][0] for e in kinds("F(x)", {"F": getattr(np, name), "x": x})) or "-")
        print(ty, name, *got)
    for name in "add subtract multiply divide floor_divide remainder logaddexp hypot maximum fmin copysign".split():
        got = []
        for v in np.array(values, ty):
            for w in np.array(values, ty):
                if name == "logaddexp" and v == w == inf:
                    continue  # (its value differs)
                for x, y in (v, w), (np.full(3, v), np.full(3, w)):
                    got.append("".join(e.split()[0][0] for e in kinds("F(x, y)", {"F": getattr(np, name), "x": x, "y": y})) or "-")
        print(ty, name, *got)


# "print": the lines printed; and what is left in o, an output or an array changed in place, also when "raise" raises
def printed(g):
    """what g's errors print: NumPy's C code writes to the file 2, Sagebrush to sys.__stderr__"""
    import io
    import os
    import tempfile
    old, sys.__stderr__ = sys.__stderr__, io.StringIO()
    with tempfile.TemporaryFile() as f:
        try:
            saved = os.dup(2)
            os.dup2(f.fileno(), 2)
        except (AttributeError, OSError, NotImplementedError):
            saved = None
        try:
            g()
        finally:
            text, sys.__stderr__ = sys.__stderr__.getvalue(), old
            if saved is not None:
                os.dup2(saved, 2)
                os.close(saved)
        f.seek(0)
        return (f.read().decode() + text).strip().split("\n")


OUT = [
    ("np.sqrt([-1.,4.],out=o)", np.array([7,7], float)),
    ("np.sqrt([-1.,1e99],out=o)", np.array([7,7], "f4")),
    ("np.divide([1.,2.],[0.,1e-300],out=o)", np.array([7,7], "f4")),
    ("np.divide([1.,2.],[0.,0.],out=o,where=[True,False])", np.array([7,7], float)),
    ("np.divide([1.,2.],[0.,0.],o,where=[False,False])", np.array([7,7], float)),
    ("np.add.accumulate([H,H],out=o)", np.array([7,7], float)),
    ("np.cumsum([1.,1e99],out=o)", np.array([7,7], "f4")),
    ("np.cumsum([H,H],out=o)", np.array([7,7], float)),
    ("np.cumprod([H,H],out=o)", np.array([7,7], float)),
    ("np.divide.accumulate([1.,0.],out=o)", np.array([7,7], float)),
    ("np.sum([[H,H],[1.,1.]],axis=1,out=o)", np.array([7,7], float)),
    ("np.prod([[H,H],[1.,1.]],axis=1,out=o)", np.array([7,7], float)),
    ("np.divide.reduce([[1.,0.],[1.,1.]],axis=1,out=o)", np.array([7,7], float)),
    ("np.mean([[H,H],[1.,1.]],axis=1,out=o)", np.array([7,7], float)),
    ("np.maximum.reduce([[1e99,0.],[1.,1.]],axis=1,out=o)", np.array([7,7], "f4")),
    ("np.add.reduce([[1.,2.],[1.,1.]],axis=1,out=o,initial=1e99)", np.array([7,7], "f4")),
    ("np.sum(o,out=o[:1],keepdims=True)", np.array([1e308,1e308], float)),
    ("np.matmul(o,o,out=o)", np.array([[1e200]])),
    ("np.dot([[H,H],[1.,1.]],[1.,1.],out=o)", np.array([7,7], float)),
    ("np.matmul([[H,H],[1.,1.]],[1.,1.],out=o)", np.array([7,7], float)),
    ("np.divide.at(o,[0,1],[0.,2.])", np.array([1,1], float)),
    ("np.divide.at(o,[0,1,2],0.)", np.array([1,1,1], float)),
    ("np.divide.at(o,[0,1,2],[0,1e-300,1])", np.array([1,1,1], "f4")),
    ("np.add.at(o,[0,1],[1e99,1.])", np.array([1,1], "f4")),
    ("np.sqrt.at(o,[0,1])", np.array([-1,4], float)),
    ("np.floor_divide.at(o,[0,1],[0,2])", np.array([1,4])),
    ("np.multiply.at(o,[0,0,0],1e200)", np.array([1,4], float)),
    ("np.divide(1.,0.,out=o)", np.empty(0)),
    ("np.divide([1.,2.],0.,out=o)", np.zeros((0,2))),
    ("np.sqrt([-1.,4.,9.],out=o)", np.array([7,7], float)),
    ("np.divide([1.,4.],0.,out=o)", np.array([7,7])),
    ("np.divide(np.ones(2),np.zeros(2),out=o)", np.array([7,7], float)),
    ("np.divide(np.ones(2),np.zeros(2),o)", np.array([7,7], float)),
    ("np.divide(o,np.zeros(2),out=o)", np.array([7,7], float)),
    ("np.divide(o[::-1],o,out=o)", np.array([0,7], float)),
    ("o.__itruediv__(0)", np.array([7,7], float)),
    ("o.__imul__(np.array([1e99,1]))", np.array([7,7], "f4")),
    ("o.__ipow__(2)", np.array([1e308,7], float)),
    ("o.__ifloordiv__(0)", np.array([1,7])),
    ("o.__imatmul__(o)", np.array([[1e308,1e308],[1,1]])),
    ("o.__setitem__(slice(None),[1e99,1e-99])", np.array([1,7], "f4")),
    ("o.__setitem__(slice(None),np.array([1e99,1.]))", np.array([1,7], "f4")),
    ("o.__setitem__(slice(None),np.array([1e99]))", np.zeros(0,"f4")),
    ("o.fill(1e99)", np.array([1,7], "f4")),
    ("divmod(np.float64(1.),np.array([0.]))", np.array([1], float)),
    ("np.ones(2)/range(2)", np.array([1], float)),
    ("np.ones(2)/memoryview(bytes(2))", np.array([1], float)),
    ("np.divide.reduce([1.,0.])", np.array([1], float)),
    ("np.array([-1],int)**.5", np.array([1], float)),
]
for line, o in OUT:
    kept = o.copy()
    with np.errstate(all="print"):
        try:
            lines = printed(lambda: eval(line))
        except (ValueError, TypeError) as e:
            lines = "ValueError" if isinstance(e, ValueError) else str(e)
    print(line, lines, o.tolist())
    o = kept
    with np.errstate(all="raise"):
        try:
            eval(line)
            print("no error", o.tolist())
        except (FloatingPointError, ValueError, TypeError) as e:
            print(type(e).__name__, "" if isinstance(e, ValueError) else e, o.tolist())

# an operation on integers before it hides no error, in any mode; an error leaves nothing behind for the next operation
for mode in ("raise", "call", "log"):
    with np.errstate(all=mode):
        for line in ("np.sqrt([-1.])", "np.divide([1.],[0.])", "np.divide(np.ones(2),np.zeros(2),out=np.empty(2))",
                     "np.divide.at(np.ones(2),[0,1],0.)", "np.prod([t,t])", "np.matmul([H],[2.])", "np.int64(1)//0", "np.sqrt([4.])"):
            np.int64(1) + 1
            show(mode + " " + line, lambda: eval(line))
            show(mode + " again " + line, lambda: eval(line))
            show("quiet", lambda: np.add([1.], [2.]))

# an array-like is asked for its array once
for v in ([1., 2.], [0., 1.], [H, -1.]):
    for line in ("np.sqrt(x)", "np.ones(2)/x", "np.ones(2)*x", "np.add(x,H)", "np.add(x,x)", "np.add.reduce(x)", "np.sum(x)", "np.cumsum(x)"):
        with np.errstate(all="raise"):
            x = Asked(v)
            show(line, lambda: eval(line))
            print(x.n)
