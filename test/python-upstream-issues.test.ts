import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

// Each row gives the issue, the SciPy 1.18.1 / NumPy 2.5.1 observation,
// and the required Sagebrush result. Run each in a fresh interpreter.
// scipy.special — intentional: fixed upstream bug #26340 (cancelled
// maxima), #27140 (empty sign), #27139 (unsigned shift), #27145 (negative N).
// scipy.integrate — intentional: fixed upstream bug #13281 (empty diagnostic
// grid). #5399's options are refused as SciPy 1.18.1 refuses them.
const imports = `
import math, sys, warnings
sys.tracebacklimit = 0
from io import BytesIO
import numpy as np
import numpy.linalg as n
import scipy.special as s
import scipy.integrate as i
import scipy.io as j
`;

function row(issue: string, pin: string, expected: string, code: string) {
  test(issue, () => {
    const output = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", imports + code], { encoding: "utf8" });
    assert.equal(output.trim(), expected, issue + " (reference: " + pin + ")");
  });
}

row("scipy#26340", "nan nan", "999.0 1.0", `
v, sign = s.logsumexp([1000.,1000.,999.], b=[1.,-1.,1.], return_sign=True)
print(float(v), float(sign))
for weights in ([1.,-1.,1.], [-1.,1.,1.]):
    assert s.logsumexp([2.,2.,1.], b=weights, return_sign=True) == (1.,1.)
a = [[1000.,1000.,-900.], [1000.,1000.,-np.inf], [5.,4.,3.]]
v, sign = s.logsumexp(a, b=[-1.,1.,-1.], axis=1, return_sign=True)
assert v[0] == -900 and v[1] == -np.inf and sign.tolist() == [-1.,0.,-1.]
assert s.logsumexp(a[0], b=[1.,-1.,1.]) == -900
assert s.logsumexp([2000,2000,1000,1000,-900], b=[1,-1,1,-1,1]) == -900
`);

// SciPy's rounded sums decide the first: log 256 is what survives of 1. The
// references are mpmath's at 400 digits, with the arguments taken exactly.
row("logsumexp against exact sums", "5.545177444479562 1.0", "5.0 1.0", `
print(*map(float, s.logsumexp([5.,5.,5.], b=[1e16,1.,-1e16], return_sign=True)))
cases = [([2,2,1,1], [1,-1,1e308,1e308], 710.889355822726, 1), ([0,0], [1e308,1e308], 709.889355822726, 1),
         ([800,3], [1e-320,1], 63.172759109026096, 1), ([1,0], [1,-2.718281828459045], -36.47280459058011, 1),
         ([0,1e-15], [1,-1], -34.538776394910684, -1), ([700,700,-900,2], [.1,-.1,1e-300,0], -1590.7755278982138, 1),
         ([3,3,3,2], [.1,.2,-.3,1e-17], -34.99862979274395, 1), ([-900], [-1], -900., -1),
         ([1000,2], [0,0], -np.inf, 0), ([1000,1000], [1,-1], -np.inf, 0),
         ([1000,1000,-np.inf], [1,-1,-1], -np.inf, 0)]
with warnings.catch_warnings():
    warnings.simplefilter("error")
    for a, b, want, sign in cases:
        for p in (slice(None), slice(None,None,-1)):
            x, w = np.array(a, float)[p], np.array(b, float)[p]
            got = s.logsumexp(x, b=w, return_sign=True)
            assert got[1] == sign and (got[0] == want or abs(got[0]-want) <= 1e-12), (a, b, got)
            one = s.logsumexp(x, b=w)
            assert np.isnan(one) if sign < 0 else one == got[0], (a, b, one)
    x, w = np.zeros((len(cases),4)), np.zeros((len(cases),4))
    for k, (a, b, *_) in enumerate(cases):
        x[k,:len(a)], w[k,:len(b)] = a, b
    v, g = s.logsumexp(x, b=w, axis=1, return_sign=True)
    assert g.tolist() == [c[3] for c in cases]
    assert all(v[k] == s.logsumexp(x[k], b=w[k], return_sign=True)[0] for k in range(len(cases)))
    f = np.float32([5,5,5]), np.float32([1e8,1,-1e8])
    v = s.logsumexp(f[0], b=f[1])
    assert v == 5 and v.dtype == np.float32
# What is left after a group cancels, where its exps are below the normal range
assert s.logsumexp([700,700,-45,-45.5], b=[1,-1,1e45,-2e45], return_sign=True) == (57.070153914654185, -1)
assert np.isnan(s.logsumexp([700,700,-45,-45.5], b=[1,-1,1e45,-2e45]))
# Random sums with weights up to 1e45, against the exact ones (Python's decimal at 1500 digits)
import json
with open(${JSON.stringify(join(__dirname, "../../test/logsumexp_grid.json"))}) as grid:
    grid = json.load(grid)
for x, w, want, sign in grid:
    got = s.logsumexp(x, b=w, return_sign=True)
    assert got[1] == sign and abs(got[0]-want) <= 2e-13*max(1,abs(want)), (x, w, want, sign, got)
# A huge, infinite or nan weight sends only its own row through the slow sums.
redone, sums = [], s._signed_sums
s._signed_sums = lambda x, w: (redone.append(len(x)), sums(x, w))[1]
x, w = np.tile([1.,2.,3.], (50,1)), np.ones((50,3))
x[7] = 5
for dt, big, count in ((float,1e300,1), (np.float32,1e38,1), (float,np.inf,0), (float,np.nan,0)):
    u = w.astype(dt)
    u[7] = [big,-big,1]
    u[9,1] = -.5
    v, g = s.logsumexp(x.astype(dt), b=u, axis=1, return_sign=True)
    assert sum(redone) == count, (big, redone)
    one = s.logsumexp(x[:7].astype(dt), b=w[:7].astype(dt), axis=1)
    assert np.array_equal(v[:7], one) and g[:7].tolist() == [1]*7
    redone.clear()
`);

row("softmax and log_softmax of integers", "[-inf, -inf]", "[-1.31326163, -0.31326166]", `
print([round(float(x), 8) for x in s.log_softmax(np.array([0,1], np.uint16))])
for dt in ("uint8", "uint16", "uint32", "uint64", "int8", "int16", "int32", "int64"):
    big = 2**min(np.iinfo(dt).bits-1, 51)
    for x in ([0,1], [3,1], [0,big-1], [0 if dt[0] == "u" else -big,big-1]):
        for f in (s.softmax, s.log_softmax):
            y = f(np.array(x, dt))
            assert np.allclose(y, f(np.array(x, float)), rtol=1e-6, atol=1e-37), (dt, x, y)
            assert y.dtype == np.result_type(dt, np.float32)
assert s.log_softmax(np.array([-20000,20000], np.int16)).tolist() == [-40000,0]
`);

row("scipy#27140", "[-inf, -inf] [-1.0, -1.0]", "[-inf, -inf] [0.0, 0.0]", `
v, sign = s.logsumexp(np.empty((2,0)), axis=1, return_sign=True)
print(v.tolist(), sign.tolist())
v, sign = s.logsumexp(np.empty((2,0,3)), axis=(1,2), return_sign=True, keepdims=True)
assert v.shape == sign.shape == (2,1,1) and np.all(v == -np.inf) and np.all(sign == 0)
`);

row("scipy#27139", "[nan, 0.0]", "[0.26894142, 0.73105858]", `
p = s.softmax(np.array([0,1], dtype=np.uint64))
print([round(float(x), 8) for x in p])
for dt in (np.uint8, np.uint16, np.uint32, np.uint64):
    x = np.array([[0,1],[4,3]], dtype=dt)
    y = s.softmax(x, axis=-1)
    assert np.allclose(y, s.softmax(x.astype(float), axis=-1)) and np.allclose(y.sum(axis=1), 1.)
`);

row("scipy#27145", "nan", "0.0", `
print(float(s.comb(-1,0,repetition=True)))
assert s.comb(-1,0,repetition=True,exact=True) == 0
assert s.comb(0,0,repetition=True) == 1
for N, k in ((2,-1), (-1,0), (-1,2), (0,0), (3,0), (3,2)):
    for t in (np.float32, np.float64):
        v = s.comb(t(N),t(k),repetition=True)
        assert type(v) is t and s.comb(np.array([N],t),np.array([k],t),repetition=True).dtype == t and v == s.comb(max(N,0),k,repetition=True,exact=True)*(N>=0), (N,k,t,v)
for N in range(-4,5):
    for k in range(-3,5):
        want = s.comb(N,k,repetition=True,exact=True)
        assert s.comb(N,k,repetition=True) == want == s.comb([N],[k],repetition=True)[0], (N,k)
# A fractional N has a value of its own: N (N+1) ... (N+k-1) / k!
assert s.comb(-.5,1,repetition=True) == -.5 and s.comb(-.5,0,repetition=True) == 1
assert s.comb([[-1],[2]], [0,1,2], repetition=True).tolist() == [[0,0,0],[1,2,3]]
`);

row("scipy#24770", "nan+nanj", "True", `
print(abs(s.lambertw(-1/math.e) + 1) < 1e-7)
`);

row("scipy#26556", "0 0 0", "True", `
values = (s.exp2(-1074.), s.exp10(-310.), s.erfc(27.))
print(all(x > 0 and abs(x-y) <= 5e-324 for x,y in zip(values, (5e-324, 1e-310, 5.23705e-319))))
`);

row("scipy#26423", "nan", "True", `
print(math.isclose(s.betaln(1e100,1e107), -1.711809570095832e101, rel_tol=1e-14))
`);

row("scipy#3559", "-0.02525026844681163", "True", `
print(math.isclose(s.eval_legendre(998,0.), -0.02525026844680761, rel_tol=1e-14))
`);

row("scipy#26535", "1.053583186093897e-246", "True", `
print(math.isclose(s.gammainc(4539.614661308867,2638.6378101262785), 1.0535831861145413e-246, rel_tol=1e-12))
`);

const refused = "dopri5.__init__() got an unexpected keyword argument 'order'";
row("scipy#5399", refused, refused, `
def refusal(name, **opts):
    try:
        i.ode(lambda t,x:x).set_integrator(name, **opts)
    except TypeError as e:
        return str(e)
print(refusal("dopri5", order=4))
got = "%s.__init__() got an unexpected keyword argument "
assert refusal("dop853", min_step=1) == got % "dop853" + "'min_step'. Did you mean 'max_step'?"
assert refusal("lsoda", safety=.9, order=2) == got % "lsoda" + "'safety'"
assert refusal("vode", max_order_s=2) == got % "vode" + "'max_order_s'"
# SciPy takes method for every integrator and reads it only in vode.
for name in ("vode", "lsoda", "dopri5", "dop853"):
    assert refusal(name, method="bdf", rtol=1e-6, first_step=.1) is None
`);

row("scipy#13281", "ValueError negative dimensions are not allowed", "(0, 1) 0", `
calls = []
out, info = i.odeint(lambda y,t:calls.append(t), [3], [], full_output=True)
print(out.shape, len(calls))
`);

row("scipy#26794", "[0.13533568]", "True", `
with warnings.catch_warnings():
    warnings.simplefilter("ignore")
    r = i.ode(lambda t,y:-y).set_integrator("lsoda").set_initial_value([1.],0.)
    a = r.integrate(1.)
    snapshot = a.copy()
    r.integrate(2.)
print(np.array_equal(a, snapshot) and np.allclose(a, [math.exp(-1)]))
`);

row("scipy#8410", "True", "True", `
f = lambda y,t:max(0,1-t)
a, b = [i.odeint(f,[0.],np.linspace(0,20,k),tcrit=[1.])[-1] for k in (5,21)]
print(np.allclose(a,b) and np.allclose(a,[.5]))
`);

row("scipy#7379", "Illegal input detected (internal error).", "Integration successful. True", `
a, info = i.odeint(lambda y,t:np.zeros_like(y)+np.floor(t), [0.], [0.,1.5],
                   tcrit=[0.,1.,2.], full_output=True)
print(info["message"], np.allclose(a[-1],[.5]))
`);

row("scipy#10200", "['a'] ['MatWriteWarning']", "['a'] ['MatWriteWarning']", `
f = BytesIO()
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    j.savemat(f, {"_x":1, "a":2})
f.seek(0)
d = j.loadmat(f)
print(sorted(k for k in d if not k.startswith("__")), [x.category.__name__ for x in w])
assert w[0].category is j.matlab.MatWriteWarning and "_x" in str(w[0].message)
assert d["a"].tolist() == [[2]]
`);

// scipy.io — intentional: fixed upstream bug #17641. The Level 4 and Level 5
// files hold the same array, and SciPy keeps it complex only from Level 4.
row("scipy#17641", "[[1.0]]", "[[(1+2j)]]", `
def load(a, format, **kw):
    f = BytesIO()
    j.savemat(f, {"x":a}, format=format)
    f.seek(0)
    return j.loadmat(f, **kw)["x"]
print(load(np.array([1+2j]), "5", mat_dtype=True).tolist())
with warnings.catch_warnings():
    warnings.simplefilter("error")
    for dt in (np.complex64, np.complex128):
        a = np.array([[1+2j, 3]], dt)
        for kw in ({"mat_dtype":True}, {"matlab_compatible":True}):
            four, five = [load(a, v, **kw) for v in "45"]
            assert four.dtype == five.dtype == dt and np.array_equal(four, a) and np.array_equal(five, a)
assert load(np.array([[1, 2]], np.int16), "5", mat_dtype=True).dtype == np.int16
`);

row("scipy#8567", "bool", "bool", `
f = BytesIO()
j.savemat(f, {"x":np.array([True])})
f.seek(0)
print(j.loadmat(f, matlab_compatible=True)["x"].dtype)
`);

row("scipy#7752", "1 3", "1 1", `
f = BytesIO()
j.savemat(f, {"M":np.array([[1]],np.uint8)})
f.seek(0)
a = j.loadmat(f)["M"]
v = bytes([1])[0]
a[:] = 3
assert a[0,0] == 3
print(v, bytes([1])[0])
`);

row("scipy#26499", "['a�����']", "['aäöüßé']", `
b = b'MATLAB 5.0 MAT-file'.ljust(124) + bytes([0,1,73,77]) + bytes.fromhex(
    '0e00000040000000060000000800000004000000000000000500000008000000'
    '01000000060000000100010063000000040000000c0000006100e400f600fc00df00e90000000000')
print(j.loadmat(BytesIO(b))['c'].tolist())
`);

row("numpy#7906", "1", "0", `
v = np.array([0.,0.,1e-14])
print(n.matrix_rank(v,1e-13))
assert n.matrix_rank(v[None,:],1e-13) == 0
assert n.matrix_rank([3.,4.], tol=[4.5,5.]).tolist() == [1,0]
assert n.matrix_rank([3j,4.], rtol=1.) == 0
assert type(n.matrix_rank([3.,4.],1.)) is type(n.matrix_rank([3.,4.])) is int
for v in ([np.nan,1.], [np.inf,1.]):
    assert n.matrix_rank(v,1e-13) == n.matrix_rank(v,rtol=1e-13) == 1
# rtol: rank 1 exactly when the vector isn't zero and rtol < 1, whatever its length does
with warnings.catch_warnings():
    warnings.simplefilter("error")
    for v in ([1e-50], [1e50], [5e-324], [1e308]*4, np.float32([1e-45]), np.float32([3e38]*9), [1e308j,1e308], [7,9]):
        for r in (0, .5, .75, np.float32(.5), np.nextafter(1,0), 1., 1, np.float32(1), 2., -1.):
            assert n.matrix_rank(v,rtol=r) == int(r < 1), (v, r)
        assert n.matrix_rank(v,rtol=np.float32([.5,1,2])).tolist() == [1,0,0]
        assert n.matrix_rank(v,tol=np.float32(0)) == 1 and n.matrix_rank(v,tol=np.inf) == 0
    v = np.array([1234567],np.float32)
    assert n.matrix_rank(v,1234567.) == n.matrix_rank(v[None,:],1234567.) == 0 and n.matrix_rank(v,1234566.99) == 1
# a zero vector has rank 0 even where its length 0 exceeds the tolerance
assert n.matrix_rank([0.,0.],-1.) == n.matrix_rank([],1.) == 0
# The shape follows the tolerance's alone, and is the row matrix's.
for t in (1, [1], [1,2], [[1],[9]], [], np.ones((2,3))):
    for v in ([0,0], [3.,4.], [], [np.inf,1.], [np.nan,1.]):
        for kw in ({"tol":t}, {"rtol":t}):
            assert np.shape(n.matrix_rank(v,**kw)) == np.shape(n.matrix_rank(np.ones((1,2)),**kw)) == np.shape(t)
`);

row("numpy#30917", "ValueError (int32 finfo)", "[[-2.0, 1.0], [1.5, -0.5]]", `
a = np.array([[1,2],[3,4]],dtype=np.int32)
x = n.pinv(a,rtol=None)
print(np.round(x,12).tolist())
assert x.dtype == np.float64 and np.allclose(n.pinv(a) @ a, np.eye(2))
`);

row("numpy#18527", "(0, 3) int32", "(0, 3) float64", `
x = n.pinv(np.empty((3,0),np.int32))
print(x.shape, x.dtype)
x = n.pinv(np.empty((2,0,3),np.int32),rtol=None)
assert x.shape == (2,3,0) and x.dtype == np.float64
`);

row("numpy#5422", "0.0 ['RuntimeWarning']", "0.0 []", `
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    a = n.norm(np.arange(9)-4,-2)
print(float(a), [x.category.__name__ for x in w])
with np.errstate(divide="raise"):
    assert np.allclose(n.norm([[0.,1.],[3.,4.]],-2,axis=1), [0.,2.4])
`);

row("numpy#19097", "inf 0.0", "2e+200 2e-200", `
print(float(n.norm(np.full((2,2),1e200),"fro")), float(n.norm(np.full(4,1e-200))))
x = np.array([[3e200,4e200],[3e-200,4e-200],[0.,0.]])
with np.errstate(over="raise"):
    y = n.vector_norm(x, axis=1, keepdims=True)
    assert y.shape == (3,1) and np.allclose(y[:,0], [5e200,5e-200,0.], atol=0)
    assert math.isclose(n.matrix_norm(x[:1]), 5e200)
    assert math.isclose(n.norm([3e200j,4e200]), 5e200)
    assert isinstance(n.norm([3e200,4e200]), np.float64)
    assert abs(n.norm([3e-320j,4e-320]) - 5e-320) <= 5e-324
    assert math.isclose(n.norm(np.array([3e30,4e30],np.float32)), 5e30, rel_tol=1e-6)
    # squares that fit with a sum that doesn't
    for z in ([3e154,4e154], [[3e154,4e154]], [3e154j,4e154]):
        assert math.isclose(n.norm(z), 5e154) and np.allclose(n.norm(z,axis=-1), 5e154, atol=0)
    # only some of the reductions rescaled, along each axis and over two
    y = np.array([[[3e200,1.],[3e-200,0.]],[[4e200,2.],[4e-200,0.]]])
    assert np.allclose(n.norm(y,axis=0), [[5e200,5**.5],[5e-200,0.]], rtol=1e-15, atol=0)
    assert np.allclose(n.norm(y,axis=(0,2)), [5e200,5e-200], rtol=1e-15, atol=0)
    assert n.norm([np.inf,1e200]) == np.inf and np.isnan(n.norm([np.nan,1e200]))
    # the error state is as it was
    try:
        np.sum(np.full(2,1e308))
    except FloatingPointError:
        pass
    else:
        raise AssertionError("overflow not raised")
# the length itself overflows, which is reported
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    assert n.norm([1.7e308]*2) == np.inf
assert [x.category for x in w] == [RuntimeWarning]
`);

row("numpy#28707", "True (Haswell)", "True", `
print(np.allclose(n.pinv(np.ones((2,2)),rcond=0.), np.full((2,2),.25)))
`);

row("numpy#33488", "ValueError list.remove(x): x not in list", "True", `
a, b = np.eye(4).reshape(2,2,2,2), np.eye(2)
x = n.tensorsolve(a,b,axes=(-2,-1))
print(np.array_equal(x,b) and np.array_equal(x,n.tensorsolve(a,b,axes=(2,3))))
`);

// Open contracts. Guard the observed behavior without changing it.
row("numpy#20280", "[-0.14142136, 0.14142136]", "True", `
print(bool(np.all(np.isnan(n.eigvalsh([[np.nan,.1],[.1,1.]])))))
`);

row("numpy#4280", "0", "LinAlgError", `
try:
    print(n.matrix_rank([[np.inf,0],[0,1]]))
except n.LinAlgError as e:
    print(type(e).__name__)
`);

row("numpy#28890", "ValueError (out cannot broadcast)", "(7, 8, 9) True True", `
a = np.ones((3,4,5),complex)
out = np.empty((7,8,9),complex)
r = np.fft.fftn(a,s=out.shape,axes=(0,1,2),out=out)
print(r.shape, r is out, np.allclose(r,np.fft.fftn(a,s=out.shape,axes=(0,1,2))))
a = np.arange(12.).reshape(3,4)
for fun in (np.fft.fft2,np.fft.ifft2,np.fft.rfft2):
    for size in ((2,6),(3,7),(5,2)):
        ref = fun(a,s=size)
        out = np.empty(ref.shape,complex)
        assert fun(a,s=size,out=out) is out and np.allclose(out,ref)
try:
    np.fft.fft2(a,s=(4,1),out=np.empty((4,2),complex))
except ValueError:
    pass
else:
    raise AssertionError("resized singleton broadcast to a wrong output shape")
`);

row("numpy#33396", "[False, False, False] (indeterminate padding)", "[True, True, True]", `
print([bool(np.fft.hfft(np.array([],dtype=np.int64),n=1)[0] == 0) for k in range(3)])
`);
