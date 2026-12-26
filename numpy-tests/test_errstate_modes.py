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
