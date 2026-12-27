import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

// lib/scipy/integrate.py where it is not SciPy (scipy-tests/ compares the
// rest with SciPy itself): what it does not implement raises an error, never
// a plausible answer. LSODA failures preserve defined partial results and
// fill undefined rows and optional slots deterministically.
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });

test("odeint: an empty diagnostic grid has no intervals or callbacks (scipy#13281)", () => {
  assert.equal(py(`
from scipy.integrate import odeint
calls=[]
def rhs(y,t):
    calls.append(t)
    return [-.75*y[0]]
print(odeint(rhs,1.25,[]).shape,len(calls))
out,info=odeint(rhs,1.25,[],full_output=True)
print(out.shape,len(calls))
for key in ("hu","tcur","tolsf","tsw","nst","nfe","nje","nqu","mused"):
    assert info[key].shape == (0,)
assert info["message"].startswith("Nothing was done")
print(odeint(rhs,1.25,[0.],full_output=True)[0].tolist(),len(calls))
`), "(0, 1) 0\n(0, 1) 0\n[[1.25]] 0\n");
});

test("odeint: a single NaN time preserves the initial row without callbacks", () => {
  assert.equal(py(`
from scipy.integrate import odeint
calls=[]
def rhs(y,t):
    calls.append(t)
    return -y
for full in (False,True):
    value=odeint(rhs,[1.25,-0.0],[float('nan')],full_output=full)
    out,info=value if full else (value,None)
    print(out.shape,str(out.dtype),[[float(v).hex() for v in row] for row in out.tolist()],len(calls))
    if full:
        print(info['message'],len(info['nst']))
`), "(1, 2) float64 [['0x1.4000000000000p+0', '-0x0.0p+0']] 0\n(1, 2) float64 [['0x1.4000000000000p+0', '-0x0.0p+0']] 0\nNothing was done; the integration time was 0. 0\n");
});

test("scipy.integrate: IEEE division preserves signed infinities and NaNs", () => {
  assert.equal(py(`
import math
from scipy._lsoda import _div, _fnorm, _intdy, _prja, _getrs, _State
pairs=[(1.,0.),(-1.,0.),(1.,-0.),(-1.,-0.),(0.,0.),(0.,-0.),(float('nan'),0.),(float('inf'),0.),(float('-inf'),-0.),(3.,2.),(-0.,2.),(1.,float('inf')),(float('inf'),float('inf'))]
print([float(_div(a,b)).hex() for a,b in pairs])
print(_fnorm(1,[1.],[0.]),_fnorm(1,[0.],[0.]))
st=_State(1,[1e-8],[1e-8],1,2,None,36,21)
st.h=0.;st.hu=0.;st.nyh=1;st.nq=1;st.l=2
out=[0.]
print(_intdy(st,0.,[1.,0.],out),math.isnan(out[0]))
st.el0=1.;st.miter=2
_prja(st,lambda t,y,out: out.__setitem__(0,-y[0]),[1.],[1.],[0.],[0.],[-1.],[0.,0.,0.],[0])
print(math.isnan(st.pdnorm),st.nje,st.nfe)
x=[1.]
_getrs([0.],[0],x,1)
print(float(x[0]).hex())
`), "['inf', '-inf', '-inf', 'inf', 'nan', 'nan', 'nan', 'inf', 'inf', '0x1.8000000000000p+0', '-0x0.0p+0', '0x0.0p+0', 'nan']\n0.0 0.0\n0 True\nTrue 1 1\ninf\n");
});

test("odeint: extreme initial steps preserve finite constant rows", () => {
  assert.equal(py(`
import warnings
import numpy as np
from scipy.integrate import odeint
cases=[('decay',[0.,1e-160],{}),('decay',[0.,1e-170,2e-170],{}),('zero',[0.,1e160],{}),('zero',[0.,1e-160],{}),('decay',[0.,-1e-170,-2e-170],{}),('decay',[0.,1e-160],{'hmax':1e-161})]
for kind,times,options in cases:
    rhs=(lambda y,t:-y) if kind=='decay' else (lambda y,t:0.*y)
    with warnings.catch_warnings(record=True) as seen:
        warnings.simplefilter('always')
        out,info=odeint(rhs,[1.],times,full_output=True,**options)
    print(out.shape,str(out.dtype),bool(np.all(np.isfinite(out))),bool(np.all(out==1.)),info['message'],len(seen))
`), "(2, 1) float64 True True Integration successful. 0\n(3, 1) float64 True True Integration successful. 0\n(2, 1) float64 True True Integration successful. 0\n(2, 1) float64 True True Integration successful. 0\n(3, 1) float64 True True Integration successful. 0\n(2, 1) float64 True True Integration successful. 0\n");
});

test("odeint: a short grid's direction is checked in NumPy's inferred dtype before float conversion (#5013)", () => {
  // SciPy checks np.diff(t): int64 and uint64 diffs wrap, int64 with uint64
  // (or a float) is float64, and ints beyond uint64 are diffed exactly as objects.
  assert.equal(py(`
from scipy.integrate import odeint
for times in ([0,2**53+1,2**53],(2**53,2**53+1,0),[-2**63,0,1],[0,10**400,0],[0.,2**64+1,2**64],
              [0,2**53+1,2.**53],[0,2**63+1,2**63],[2**63,2**63+2,2**63+1],[-2**63,2**53+1,2**53]):
    try:
        print(odeint(lambda y,t:[0.],[1.],times).tolist())
    except ValueError as exc:
        print(type(exc).__name__,str(exc))
`), "ValueError The values in t must be monotonically increasing or monotonically decreasing; repeated values are allowed.\n".repeat(5) +
    "[[1.0], [1.0], [1.0]]\n".repeat(4));
});

test("odeint: each critical time is reached before the next output", () => {
  assert.equal(py(`
import numpy as np
from scipy.integrate import odeint
for times,h0,critical,expected in [([0.,1.],1.,[.5,1.],.02),([1.,0.],-1.,[.5,0.],-.02)]:
    calls=[]
    def pulse(y,t):
        calls.append(t)
        return [1. if .49<=t<=.51 else 0.]
    out,info=odeint(pulse,[0.],times,h0=h0,tcrit=critical,full_output=True)
    # Section 3.1's scalar analytic ceiling; a missed pulse is 0.02 away.
    print(out.shape,str(out.dtype),bool(np.all(np.isfinite(out))),abs(float(out[-1,0])-expected)<=3e-7,.5 in calls,info['message'])
`), "(2, 1) float64 True True True Integration successful.\n(2, 1) float64 True True True Integration successful.\n");
});

// #4324: a tcrit that is not an output time still clips the first output's
// steps (tcur just below 1.5), then the solve continues past it to t[-1].
// The bits are SciPy 1.18.1's (also checked live in scipy-tests/_odeint_checks.py).
test("odeint: a critical time between outputs clips the first stop, then the solve continues", () => {
  assert.equal(py(`
from scipy.integrate import odeint
calls=[]
def ramp(y,t):
    calls.append(t)
    return [1.]
sol,info=odeint(ramp,[0.],[0.,1.2,1.6],tcrit=[1.5],full_output=True)
print([[float(v).hex() for v in row] for row in sol])
print([float(v).hex() for v in info['tcur']],info['nst'].tolist(),info['nfe'].tolist(),info['nje'].tolist())
print(max(calls[:info['nfe'][0]])<=1.5,float(max(calls)).hex(),len(calls),info['message'])
`), "[['0x0.0p+0'], ['0x1.3333333333333p+0'], ['0x1.999999999999ap+0']]\n" +
    "['0x1.7fffffffffffep+0', '0x1.07f0f688d34a2p+1'] [4, 5] [5, 6] [0, 0]\n" +
    "True 0x1.07f0f688d34a2p+1 6 Integration successful.\n");
});

// The explicit solvers accepted these float-convertible grids before
// dtype-preserving validation. SciPy rejects them, so pin the old results.
test("solve_ivp: explicit solvers retain float-convertible grids", () => {
  assert.equal(py(`
import numpy as np
from scipy.integrate import solve_ivp
for grid in (["0","1"], [0,"1"], np.array(["0","1"],object), np.array([b"0",b"1"],object)):
    r=solve_ivp(lambda t,y:-y,[0,1],[1.],t_eval=grid)
    print(r.t.dtype,r.y.dtype,r.y.tolist())
for dtype in (bool,np.uint8):
    r=solve_ivp(lambda t,y:-y,[1,0],[1.],t_eval=np.array([1,0],dtype))
    print(r.t.dtype,r.y.dtype,r.y.tolist())
for dtype in (object,complex):
    r=solve_ivp(lambda t,y:-y,[0,1],[1.],method="DOP853",t_eval=np.array([0,1],dtype))
    print(r.t.dtype,r.y.dtype,r.y.tolist())
r=solve_ivp(lambda t,y:-y,[0,1],[1.],t_eval=np.array([0,1+1j]))
print(r.t.dtype,r.y.dtype,r.y.tolist())
`), "float64 float64 [[1.0, 0.36809007647621717]]\n".repeat(4)
    + "float64 float64 [[1.0, 2.718326999501694]]\n".repeat(2)
    + "float64 float64 [[1.0, 0.3678794437656011]]\n".repeat(2)
    + "float64 float64 [[1.0, 0.36809007647621717]]\n");
});

// SciPy 1.18.1 / NumPy 2.5.1. The large requested first step forces
// rejection. Preserve the first interpolant while the solver runs on.
test("Radau and BDF: dense stiff system, constant and numerical Jacobians", () => {
  const out = py(`
from scipy.integrate import solve_ivp, Radau, BDF
for cls in (Radau,BDF):
    try:
        def f(t,y):
            return [-1000*y[0]+999*y[1],-y[1]]
        s=cls(f,0,[0,1],1,jac=[[-1000,999],[0,-1]],first_step=.001)
        s.step()
        d=s.dense_output()
        print([round(float(z),10) for z in d([.0001,.0002])[0]])
        print(cls.__name__, s.status, s.nfev, s.njev, s.nlu, d(.0001).shape, str(s.y.dtype))
        while s.status=="running":
            s.step()
        print(s.status,s.nfev,s.njev,s.nlu,round(float(d(.0001)[0]),10),round(float(s.y[0]),10))
        r=solve_ivp(f,[0,1],[0,1],method=cls,t_eval=[0,1],dense_output=True)
        print(r.nfev,r.njev,r.nlu,r.status,r.y.shape,str(r.t.dtype),round(float(r.sol(.1)[0]),10))
    except Exception as e:print(type(e).__name__,str(e))
`);
  assert.equal(out, [
    "[0.094910193, 0.1809984373]",
    "Radau running 14 0 4 (2,) float64",
    "finished 91 0 22 0.094910193 0.3678815716",
    "120 2 32 0 (2, 2) int64 0.9048373769",
    "[0.0994362558, 0.1988725116]",
    "BDF running 14 0 2 (2,) float64",
    "finished 88 0 14 0.0994362558 0.3680419003",
    "84 1 14 0 (2, 2) int64 0.905888524",
    "",
  ].join("\n"));
});

test("scipy.integrate: unimplemented options raise NotImplementedError", () => {
  const out = py(`
import numpy as np
from scipy.integrate import odeint, solve_ivp
f = lambda y, t: [-y[0]]
cases = [
    lambda: odeint(f, [1.0], [0, 1], ml=1, mu=1),
    lambda: solve_ivp(lambda t, y: -y, [0, 1], [1.0], method="Radau", jac_sparsity=[[1]]),
    lambda: solve_ivp(lambda t, y: -y, [0, 1], [1.0], method="BDF", jac_sparsity=[[1]]),
    lambda: solve_ivp(lambda t, y: -y, [0, 1], [1.0], method="LSODA"),
]
for c in cases:
    try:
        c()
        print("no error")
    except NotImplementedError as e:
        print("NotImplementedError", str(e).split(" is not")[0])
`);
  assert.equal(out, [
    "NotImplementedError odeint: ml and mu (a banded Jacobian for the stiff method)",
    "NotImplementedError Radau: jac_sparsity",
    "NotImplementedError BDF: jac_sparsity",
    "NotImplementedError solve_ivp: method='LSODA' (an implicit method for stiff problems)",
    "",
  ].join("\n"));
});

test("odeint: LSODA warnings, defined partial output and deterministic undefined slots", () => {
  const out = py(`
import warnings, math
import numpy as np
from scipy.integrate import odeint, ODEintWarning
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    sol, info = odeint(lambda y,t: [-y[0]], [1.], [0.,1.,2.,3.], mxstep=1, full_output=True)
print([(x.category.__name__,str(x.message)) for x in w])
print(info["message"],info["lenrw"],info["leniw"],info["imxer"])
print(abs(sol[1,0]-math.exp(-info["tcur"][0])) < 1e-6,
      bool(np.all(np.isnan(sol[2:]))),int(info["nfe"][0]),info["nfe"][1:].tolist())
print([str(info[k].dtype) for k in ("hu","tcur","tolsf","tsw","nst","nfe","nje","nqu","mused")])
for f, y0 in ((lambda y,t: [-y[0],1.],[1.]),(lambda y,t: [-y[0]],[1.+1j])):
    try:
        odeint(f,y0,[0.,1.])
    except (RuntimeError,TypeError) as e:
        print(type(e).__name__,str(e))
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    odeint(lambda y,t: [-y[0]],[1.],[0.,1.],printmessg=True)
print([(x.category.__name__,str(x.message)) for x in w])
`);
  assert.equal(out, [
    "[('ODEintWarning', 'Excess work done on this call (perhaps wrong Dfun type). Run with full_output = 1 to get quantitative information.')]",
    "Excess work done on this call (perhaps wrong Dfun type). 36 21 -1",
    "True True 3 [0, 0]",
    "['float64', 'float64', 'float64', 'float64', 'int32', 'int32', 'int32', 'int32', 'int32']",
    "RuntimeError The size of the array returned by func (2) does not match the size of y0 (1).",
    "TypeError odeint: y0 is complex; odeint integrates real systems (use solve_ivp for complex ones)",
    "[('ODEintWarning', 'Integration successful.')]", "",
  ].join("\n"));
});

test("odeint: early validation precedes workspace assignment; illegal input keeps stale snapshots", () => {
  const out = py(`
import warnings
from scipy.integrate import odeint
for kw in ({"ixpr":2},{"mxhnil":-1},{"hmax":-1.},{"rtol":1e-20,"atol":1e-20}):
    calls=[0]
    def f(y,t):
        calls[0]+=1
        return [-y[0]]
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        sol, info = odeint(f,[1.],[0.,1.],full_output=True,**kw)
    print(sol.tolist(),info["lenrw"],info["leniw"],int(info["nfe"][0]),calls[0],len(w),w[0].category.__name__)
import math
calls=[]
def decay(y,t):
    calls.append(t)
    return [-y[0]]
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    sol,info=odeint(decay,[1.],[0.,1.,2.],tcrit=[1.5,1.7],full_output=True)
# item 10: SciPy 1.18.1 reports illegal input and repeats row 1 here; master and this port integrate on to t=2
print(sol.shape,str(sol.dtype),len(w),info["message"],all(abs(float(sol[i,0])-math.exp(-t))<=3e-7 for i,t in enumerate([0.,1.,2.])),sol[1].tolist()!=sol[2].tolist(),info["tcur"][1]>info["tcur"][0],1.5 in calls and 1.7 in calls,info["nfe"].tolist())
`);
  assert.equal(out, [
    "[[1.0], [1.0]] 0 0 0 0 1 ODEintWarning",
    "[[1.0], [1.0]] 0 0 0 0 1 ODEintWarning",
    "[[1.0], [1.0]] 0 0 0 0 1 ODEintWarning",
    "[[1.0], [1.0]] 36 21 0 1 1 ODEintWarning",
    "(3, 1) float64 0 Integration successful. True True True True [53, 93]", "",
  ].join("\n"));
});

test("odeint: Dfun, col_deriv, tolerance vectors, workspace and accepted inert options", () => {
  const out = py(`
import warnings
import numpy as np
from scipy.integrate import odeint
f=lambda y,t: [-1000*y[0]+2*y[1],-y[1]]
base=odeint(f,[1.,1.],[0.,.1,1.])
for col in (0,1):
    calls=[0]
    def jac(y,t):
        calls[0]+=1
        return [[-1000.,0.],[2.,-1.]] if col else [[-1000.,2.],[0.,-1.]]
    sol,info=odeint(f,[1.,1.],[0.,.1,1.],Dfun=jac,col_deriv=col,full_output=True)
    print(col,bool(np.max(np.abs(sol-base)) < 1e-7),calls[0] > 0,int(info["nje"][-1])==calls[0],info["lenrw"],info["leniw"])
for kw in ({"hmin":100.},{"ixpr":1},{"mxhnil":1}):
    sol=odeint(lambda y,t: [-y[0]],[1.],[0.,1.],**kw)
    print(bool(np.array_equal(sol,odeint(lambda y,t: [-y[0]],[1.],[0.,1.]))))
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    sol,info=odeint(lambda y,t: [-10.**i*y[i] for i in range(12)],[1.]*12,[0.,1.],mxords=0,full_output=True)
print(info["message"],info["lenrw"],info["leniw"],len(w))
`);
  assert.equal(out, [
    "0 True True True 52 22", "1 True True True 52 22",
    "True", "True", "True",
    "Internal workspace insufficient to finish (internal error). 274 32 1", "",
  ].join("\n"));
});

// SciPy 1.18.1 (NumPy 2.5.1) converts y0, rtol/atol and tcrit with a safe cast to float64: object and text arrays
// are refused, each with its own error, before any RHS call (#5012).
test("odeint: object and text arrays for y0, rtol, atol and tcrit are refused, not cast", () => {
  const out = py(`
import numpy as np
from scipy.integrate import odeint
calls=[0]
def f(y,t):
    calls[0]+=1
    return -y
for kw in ({"rtol":np.array([1e-8],dtype=object)},{"rtol":np.array(["1e-8"])},{"atol":np.array([1e-8],dtype=object)},
           {"atol":np.array(["1e-8"])},{"tcrit":np.array([1.],dtype=object)},{"tcrit":np.array(["1.0"])}):
    try:
        odeint(f,[1.],[0.,1.],**kw)
    except Exception as e:
        print(type(e).__name__,e)
for y0 in (np.array([1.],dtype=object),np.array(["1.0"])):
    try:
        odeint(f,y0,[0.,1.])
    except TypeError as e:
        print("TypeError",e)
print(calls[0])
sol=odeint(f,np.array([1],dtype=np.int32),[0.,1.],rtol=np.array([1e-8],dtype=np.float32),atol=np.array([1e-10]),tcrit=np.array([1]))
print(bool(abs(float(sol[-1,0])-np.exp(-1.)) < 1e-6))
`);
  assert.equal(out, [
    "error Error converting relative tolerance.", "error Error converting relative tolerance.",
    "error Error converting absolute tolerance.", "error Error converting absolute tolerance.",
    "error Error constructing critical times.", "error Error constructing critical times.",
    "TypeError Cannot cast array data from dtype('O') to dtype('float64') according to the rule 'safe'",
    "TypeError Cannot cast array data from dtype('<U3') to dtype('float64') according to the rule 'safe'",
    "0", "True", "",
  ].join("\n"));
});

// Only an ndarray goes through the safe cast: lists of numeric text, str scalars and array-likes (a pandas Series
// included) are converted as SciPy converts them; a rank-0 array says "scalar"; the cast precedes the rank check (#5012).
test("odeint: only ndarray inputs take the safe cast; numeric text, str scalars and array-likes still convert", () => {
  const out = py(`
import sys; sys.path.insert(0, ${JSON.stringify(join(__dirname, "..", "..", "optional", "pandas", "py"))})
import numpy as np, pandas as pd
from scipy.integrate import odeint
f=lambda y,t:-y
def go(*a,**k):
    try:
        print(abs(float(odeint(f,*a,**k)[-1,0])-np.exp(-1.)) < 1e-6)
    except Exception as e:
        print(type(e).__name__,e)
class Like:
    def __array__(self,dtype=None,copy=None):
        return np.array([1e-8],dtype=object if dtype is None else dtype)
for y0 in (["1.0"],("1.0",),"1.0"):
    go(y0,[0.,1.])
try:
    odeint(f,["oops"],[0.,1.])
except ValueError:
    print("ValueError")
for k,v in (("rtol","1e-8"),("atol","1e-8"),("tcrit","1.0")):
    go([1.],[0.,1.],**{k:np.str_(v)})
    go([1.],[0.,1.],**{k:pd.Series([float(v)],dtype=object)})
    go([1.],[0.,1.],**{k:pd.Series([v],dtype=str)})
go([1.],[0.,1.],rtol=Like())
for y0 in (np.array(1.0,dtype=object),np.array("1.0"),np.array([[1.0]],dtype=object),np.array([["1.0"]])):
    go(y0,[0.,1.])
`);
  assert.equal(out, [
    "True", "True", "True", "ValueError",
    ...Array(10).fill("True"),
    "TypeError Cannot cast scalar from dtype('O') to dtype('float64') according to the rule 'safe'",
    "TypeError Cannot cast scalar from dtype('<U3') to dtype('float64') according to the rule 'safe'",
    "TypeError Cannot cast array data from dtype('O') to dtype('float64') according to the rule 'safe'",
    "TypeError Cannot cast array data from dtype('<U3') to dtype('float64') according to the rule 'safe'", "",
  ].join("\n"));
});

test("solve_ivp: a NaN derivative ends the run (status -1); a derivative is assigned into y0's shape, as SciPy's (#3820)", () => {
  const out = py(`
import numpy as np
from scipy.integrate import solve_ivp
s = solve_ivp(lambda t, y: [float("nan")], (0.0, 0.25), [1.0])
print(s.status, s.success)
seen = []
s = solve_ivp(lambda t, y: (seen.append(y.shape), -np.reshape(y, (1, 1)))[1], (0.0, 0.25), [1.0])
print(s.status, s.y.shape[0], seen[:3])
try:
    solve_ivp(lambda t, y: np.ones((2, 1)), (0.0, 0.25), [1.0, 2.0])
except ValueError as e:
    print("ValueError", e)
`);
  assert.equal(out, [
    "-1 False",
    "0 1 [(1,), (1, 1), (1,)]", // (SciPy's initial step gives its second call y0 + h0 * f0, of f0's (1, 1) shape)
    "ValueError could not broadcast input array from shape (2,1) into shape (2,)",
    "",
  ].join("\n"));
});

test("solve_ivp: RK45/RK23 dense output of a finite solution near the float range does not overflow (#4993)", () => {
  assert.equal(py(`
from scipy.integrate import solve_ivp
M = float.fromhex("0x1.fffffffffffffp+1023")
for m in ("RK45", "RK23"):
    s = solve_ivp(lambda t, y: [M/4], (1, 2), [M/4], method=m, first_step=.25, atol=M/2, rtol=.125, dense_output=True)
    print(m, s.status, [float(s.sol(x)[0]).hex() for x in (1.5, 2.0)], float(s.y[0][-1]).hex())
`), [
    "RK45 0 ['0x1.7ffffffffffffp+1022', '0x1.ffffffffffffep+1022'] 0x1.ffffffffffffep+1022",
    "RK23 0 ['0x1.7ffffffffffffp+1022', '0x1.fffffffffffffp+1022'] 0x1.ffffffffffffep+1022",
    "",
  ].join("\n"));
});

test("solve_ivp: RK dense output near the float range: complex states, an overflowing magnitude product, no OverflowError (#4993)", () => {
  assert.equal(py(`
from scipy.integrate import solve_ivp
M = float.fromhex("0x1.fffffffffffffp+1023")
kw = dict(rtol=.125, atol=M/2)
for m in ("RK45", "RK23"):
    s = solve_ivp(lambda t, y: [0j], (0, 1), [complex(2.**1001, 1.)], method=m, first_step=1, dense_output=True, **kw)
    v = s.sol(.5)[0]
    s = solve_ivp(lambda t, y: [0j], (0, 1), [complex(2.**1001, 1.)], method=m, first_step=1, t_eval=[.5], **kw)
    print(m, v == complex(2.**1001, 1.), s.y[0][0] == complex(2.**1001, 1.))
s = solve_ivp(lambda t, y: [2.**1023 * (1-t)], (0, 2), [0.], method="RK23", first_step=2, dense_output=True, **kw)
print(s.status, float(s.sol(1)[0]).hex())
d = 11 * 2.**1017
s = solve_ivp(lambda t, y: [d], (0, 1), [M-d], method="RK45", first_step=1, dense_output=True, **kw)
print(float(s.y[0][-1]).hex(), float(s.sol(1)[0]) in (M, float("inf")))
s = solve_ivp(lambda t, y: [2.**1022], (0, 1), [0.], method="RK23", first_step=1, dense_output=True, **kw)
print(float(s.sol(8)[0]))
`), [
    "RK45 True True",
    "RK23 True True",
    "0 0x1.0000000000000p+1022",
    "0x1.fffffffffffffp+1023 True",
    "inf",
    "",
  ].join("\n"));
});

test("solve_ivp: RK45 dense output near the float range keeps a tiny finite imaginary part (#4993)", () => {
  assert.equal(py(`
from scipy.integrate import solve_ivp
M = float.fromhex("0x1.fffffffffffffp+1023"); u = 2.**-1074
for d in (2.**1021, 12 * 2.**1017):
    kw = dict(method="RK45", first_step=1, rtol=.125, atol=M/2)
    s = solve_ivp(lambda t, y: [complex(d, 0)], (0, 1), [complex(M-d, u)], dense_output=True, **kw)
    v = complex(s.sol(1)[0])
    w = complex(solve_ivp(lambda t, y: [complex(d, 0)], (0, 1), [complex(M-d, u)], t_eval=[1.], **kw).y[0][0])
    print(v.real.hex(), v.imag.hex(), w == v)
`), [
    "0x1.fffffffffffffp+1023 0x0.0000000000001p-1022 True",
    "inf 0x0.0000000000001p-1022 True",
    "",
  ].join("\n"));
});

// Per-component tolerances are used per component, never broadcast from one element (#3924). SciPy 1.18.0 gives
// 0.453999297659 for the issue's odeint call; broadcasting rtol[0] gives 0.4539978. Two components exchanged with
// their tolerances give the exchanged solution exactly (the error norms are symmetric in two components), and
// differ from both broadcasts, for rtol and atol vectors in odeint and in solve_ivp's explicit methods.
test("odeint and solve_ivp: rtol and atol vectors apply per component, not broadcast", () => {
  const out = py(`
import numpy as np
from scipy.integrate import odeint, solve_ivp
t=[0.,1.,3.,10.]
print(abs(odeint(lambda y,t: -y,[100.,10000.],t,rtol=[1e-6,1e-11],atol=0.)[-1,1]/0.453999297659-1) < 1e-10)
def ode(y0,**k):
    return odeint(lambda y,t: -y,y0,t,**k)[-1]
def ivp(m):
    return lambda y0,**k: solve_ivp(lambda t,y: -y,[0.,10.],y0,method=m,**k).y[:,-1]
for name,run,y0,lo,hi,other in (("odeint",ode,[100.,10000.],1e-6,1e-11,0.),
                                ("RK45",ivp("RK45"),[1.,2.],1e-3,1e-10,0.),("RK23",ivp("RK23"),[1.,2.],1e-3,1e-10,0.),
                                ("DOP853",ivp("DOP853"),[1.,2.],1e-3,1e-10,0.)):
    for kind,fixed in (("rtol",other),("atol",1e-13)):
        k=lambda a,b: {kind:[a,b],("atol" if kind=="rtol" else "rtol"):fixed}
        a=run(y0,**k(lo,hi))
        swapped=run(y0[::-1],**k(hi,lo))[::-1]
        first,last=run(y0,**k(lo,lo)),run(y0,**k(hi,hi))
        print(name,kind,bool((a==swapped).all()),bool((a!=first).any()),bool((a!=last).any()))
`);
  const rows = ["odeint", "RK45", "RK23", "DOP853"].flatMap((m) => [`${m} rtol True True True`, `${m} atol True True True`]);
  assert.equal(out, ["True", ...rows, ""].join("\n"));
});

// Unequal rates hold each tolerance to its own component against SciPy 1.18.0's values (black-box runs from the
// review of #8656): RK45 with the loosest rtol used for every step, odeint with the atol vector reversed, and odeint
// losing the rtol-vector mode when atol is a vector too (more than mxstep=22 steps, a warning) all move them.
test("odeint and solve_ivp: per-component tolerances match SciPy with unequal rates (#3924)", () => {
  const out = py(`
import warnings
from scipy.integrate import odeint, solve_ivp
near=lambda v,ref: abs(float(v)/ref-1) < 1e-9
print(near(solve_ivp(lambda t,y: [-0.2*y[0],-2*y[1]],[0.,3.],[1.,2.],rtol=[1e-2,1e-9],atol=0.).y[1,-1],0.00495750436252769))
print(near(odeint(lambda y,t: [-0.2*y[0],-2*y[1]],[1.,2.],[0.,3.],rtol=1e-12,atol=[1e-2,1e-9])[-1,1],0.00495750431856373))
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    y,info=odeint(lambda y,t: [-0.2*y[0],-2*y[1],-0.03*y[2]],[1.,2.,3.],[0.,3.],rtol=[1e-4,1e-3,1e-9],
                  atol=[1e-2,1e-10,1e-4],mxstep=22,full_output=True)
print(near(y[-1,1],0.004972899795325013),info["nst"].tolist(),info["message"],len(w))
`);
  assert.equal(out, "True\nTrue\nTrue [22] Integration successful. 0\n");
});

// lib/scipy/integrate.py's event handling is master's (merge base 50d09032; PR #12708's Codex rounds restored it),
// but for one shim: an event value that is a size-1 array is taken as its element before master's float(), as
// master's NumPy float() took it, ndarray.__float__ being 0-d only now, as NumPy 2.5.1's. Each value float()'d, its
// sign by Python's comparisons, the root by _brentq on the raw values. These cases give SciPy 1.18.1's output,
// pinned so: Codex round 2 findings 5 and 6, the narrow check's item 16 (a complex subclass with __float__,
// converted by it, finishing), np.array([1.]) and np.array([[1.]]) events finishing with no events (as master's
// too), and a one-element array's crossing refused as SciPy's brentq refuses it.
test("solve_ivp events: master's event handling, where it is SciPy's", () => {
  assert.deepEqual(py("import warnings\nfrom decimal import Decimal\nimport numpy as np\nfrom scipy.integrate import solve_ivp\nwarnings.simplefilter(\"ignore\")\nnan = float(\"nan\")\ndef run(label, ev, fun=lambda t, y: 0*y, y0=(1.,), terminal=False, direction=0):\n    for e in (ev if isinstance(ev, list) else [ev]):\n        e.terminal, e.direction = terminal, direction\n    try:\n        r = solve_ivp(fun, (0, 1), list(y0), first_step=.25, events=ev)\n        out = (int(r.status), float(r.t[-1]), [[float(v) for v in e] for e in r.t_events])\n    except Exception as e:\n        out = \"%s: %s\" % (type(e).__name__, e)\n    print(label, out)\nclass I(int):\n    def __float__(self):\n        return 0.0\nclass F(float):\n    def __le__(self, x):\n        return float(self) <= x - .001\nclass G(float):\n    def __ge__(self, x):\n        return False\n    def __le__(self, x):\n        return False\nclass C(complex):\n    def __float__(self):\n        return self.real\nCASES = {\n    \"complex subclass with __float__ (item 16)\": dict(ev=lambda t, y: C(1.), terminal=True),\n    \"complex subclass with __float__ crossing\": dict(ev=lambda t, y: C(t - .4)),\n    \"int subclass with __float__ 0 (narrow 13)\": dict(ev=lambda t, y: I(1), terminal=True),\n    \"positive Decimal (R1 3)\": dict(ev=lambda t, y: Decimal(\"1e-1000\"), terminal=True),\n    \"negative Decimal\": dict(ev=lambda t, y: Decimal(\"-1e-1000\"), terminal=True),\n    \"zero Decimal\": dict(ev=lambda t, y: Decimal(0), terminal=True),\n    \"array beside scalar (R1 9)\": dict(ev=[lambda t, y: np.array([1.]), lambda t, y: 1.]),\n    \"scalar beside array\": dict(ev=[lambda t, y: 1., lambda t, y: np.array([1.])]),\n    \"float subclass __le__ (R2 5)\": dict(ev=lambda t, y: F(t - .2501), terminal=True, direction=1),\n    \"float subclass both\": dict(ev=lambda t, y: G(t - .2501), terminal=True, direction=1),\n    \"object 0-d array (R2 6)\": dict(ev=lambda t, y: np.array(1., dtype=object)),\n    \"object 0-d array crossing\": dict(ev=lambda t, y: np.array(t - .4, dtype=object)),\n    \"object 0-d Decimal\": dict(ev=lambda t, y: np.array(Decimal(\"1e-1000\"), dtype=object)),\n    \"float 0-d array crossing\": dict(ev=lambda t, y: np.array(t - .4)),\n    \"np.float32 crossing\": dict(ev=lambda t, y: np.float32(t - .4)),\n    \"int\": dict(ev=lambda t, y: 1),\n    \"bool\": dict(ev=lambda t, y: True),\n    \"one-element array\": dict(ev=lambda t, y: np.array([1.])),\n    \"2-d one-element array\": dict(ev=lambda t, y: np.array([[1.]])),\n    \"one-element array crossing\": dict(ev=lambda t, y: np.array([y[0] - .5]), fun=lambda t, y: 0*y + 1, y0=(0.,)),\n    \"list value\": dict(ev=lambda t, y: [1.]),\n    \"list value crossing\": dict(ev=lambda t, y: [t - .4]),\n    \"tuple value crossing\": dict(ev=lambda t, y: (t - .4,)),\n    \"two-element list crossing\": dict(ev=lambda t, y: [t - .4, 1.]),\n    \"complex value crossing\": dict(ev=lambda t, y: complex(t - .4, 1)),\n    \"complex state crossing\": dict(ev=lambda t, y: y[0] + t - .5, fun=lambda t, y: [-.5j], y0=(1j,)),\n    \"complex state real part zero\": dict(ev=lambda t, y: y[0], fun=lambda t, y: [-.5j], y0=(1j,)),\n    \"complex state imaginary crossing\": dict(ev=lambda t, y: 1j*(y[0] - .5), fun=lambda t, y: [1+0*y[0]], y0=(0j,)),\n    \"complex NaN imaginary part\": dict(ev=lambda t, y: np.complex128(complex(t - .4, nan)), terminal=True),\n    \"complex NaN real part\": dict(ev=lambda t, y: np.complex128(complex(nan, t - .4)), terminal=True),\n    \"complex finite\": dict(ev=lambda t, y: np.complex128(complex(t - .4, 1.)), terminal=True),\n    \"real NaN\": dict(ev=lambda t, y: nan if t > .3 else t - .4, terminal=True),\n    \"real control\": dict(ev=lambda t, y: t - .4, terminal=True),\n}\nnames = ['complex subclass with __float__ (item 16)', 'float subclass __le__ (R2 5)', 'float subclass both', 'object 0-d array (R2 6)', 'float 0-d array crossing', 'int', 'bool', 'one-element array', '2-d one-element array', 'one-element array crossing', 'complex NaN real part', 'real NaN', 'real control']\nfor k in CASES:\n    if k in names:\n        run(k, **CASES[k])\n").trimEnd().split("\n"), [
    "complex subclass with __float__ (item 16) (0, 1.0, [[]])",
    "float subclass __le__ (R2 5) (1, 0.2501, [[0.2501]])",
    "float subclass both (1, 0.2501, [[0.2501]])",
    "object 0-d array (R2 6) (0, 1.0, [[]])",
    "float 0-d array crossing (0, 1.0, [[0.4]])",
    "int (0, 1.0, [[]])",
    "bool (0, 1.0, [[]])",
    "one-element array (0, 1.0, [[]])",
    "2-d one-element array (0, 1.0, [[]])",
    "one-element array crossing TypeError: only 0-dimensional arrays can be converted to Python scalars",
    "complex NaN real part (0, 1.0, [[]])",
    "real NaN (0, 1.0, [[]])",
    "real control (1, 0.4, [[0.4]])",
  ]);
});

// Backlog: the same handling where it is not SciPy's, pinned at its output here. SciPy 1.18.1's, where it still differs
// (the others now give SciPy's: each value's own sign decides whether there is an event, its float where the root is):
//   zero Decimal TypeError: ufunc 'isnan' not supported for the input types, and the inputs could not be safely coerced to any supported types according to the casting rule ''safe''
//   array beside scalar (R1 9) ValueError: setting an array element with a sequence. The requested array has an inhomogeneous shape after 1 dimensions. The detected shape was (2,) + inhomogeneous part.
//   scalar beside array ValueError: setting an array element with a sequence. The requested array has an inhomogeneous shape after 1 dimensions. The detected shape was (2,) + inhomogeneous part.
//   object 0-d array crossing TypeError: ufunc 'isnan' not supported for the input types, and the inputs could not be safely coerced to any supported types according to the casting rule ''safe''
//   list value (0, 1.0, [[]])
//   list value crossing TypeError: must be real number, not list
//   tuple value crossing TypeError: must be real number, not tuple
//   two-element list crossing ValueError: The truth value of an array with more than one element is ambiguous. Use a.any() or a.all()
//   complex value crossing TypeError: must be real number, not complex
test("solve_ivp events: master's event handling where SciPy differs (backlog)", () => {
  assert.deepEqual(py("import warnings\nfrom decimal import Decimal\nimport numpy as np\nfrom scipy.integrate import solve_ivp\nwarnings.simplefilter(\"ignore\")\nnan = float(\"nan\")\ndef run(label, ev, fun=lambda t, y: 0*y, y0=(1.,), terminal=False, direction=0):\n    for e in (ev if isinstance(ev, list) else [ev]):\n        e.terminal, e.direction = terminal, direction\n    try:\n        r = solve_ivp(fun, (0, 1), list(y0), first_step=.25, events=ev)\n        out = (int(r.status), float(r.t[-1]), [[float(v) for v in e] for e in r.t_events])\n    except Exception as e:\n        out = \"%s: %s\" % (type(e).__name__, e)\n    print(label, out)\nclass I(int):\n    def __float__(self):\n        return 0.0\nclass F(float):\n    def __le__(self, x):\n        return float(self) <= x - .001\nclass G(float):\n    def __ge__(self, x):\n        return False\n    def __le__(self, x):\n        return False\nclass C(complex):\n    def __float__(self):\n        return self.real\nCASES = {\n    \"complex subclass with __float__ (item 16)\": dict(ev=lambda t, y: C(1.), terminal=True),\n    \"complex subclass with __float__ crossing\": dict(ev=lambda t, y: C(t - .4)),\n    \"int subclass with __float__ 0 (narrow 13)\": dict(ev=lambda t, y: I(1), terminal=True),\n    \"positive Decimal (R1 3)\": dict(ev=lambda t, y: Decimal(\"1e-1000\"), terminal=True),\n    \"negative Decimal\": dict(ev=lambda t, y: Decimal(\"-1e-1000\"), terminal=True),\n    \"zero Decimal\": dict(ev=lambda t, y: Decimal(0), terminal=True),\n    \"array beside scalar (R1 9)\": dict(ev=[lambda t, y: np.array([1.]), lambda t, y: 1.]),\n    \"scalar beside array\": dict(ev=[lambda t, y: 1., lambda t, y: np.array([1.])]),\n    \"float subclass __le__ (R2 5)\": dict(ev=lambda t, y: F(t - .2501), terminal=True, direction=1),\n    \"float subclass both\": dict(ev=lambda t, y: G(t - .2501), terminal=True, direction=1),\n    \"object 0-d array (R2 6)\": dict(ev=lambda t, y: np.array(1., dtype=object)),\n    \"object 0-d array crossing\": dict(ev=lambda t, y: np.array(t - .4, dtype=object)),\n    \"object 0-d Decimal\": dict(ev=lambda t, y: np.array(Decimal(\"1e-1000\"), dtype=object)),\n    \"float 0-d array crossing\": dict(ev=lambda t, y: np.array(t - .4)),\n    \"np.float32 crossing\": dict(ev=lambda t, y: np.float32(t - .4)),\n    \"int\": dict(ev=lambda t, y: 1),\n    \"bool\": dict(ev=lambda t, y: True),\n    \"one-element array\": dict(ev=lambda t, y: np.array([1.])),\n    \"2-d one-element array\": dict(ev=lambda t, y: np.array([[1.]])),\n    \"one-element array crossing\": dict(ev=lambda t, y: np.array([y[0] - .5]), fun=lambda t, y: 0*y + 1, y0=(0.,)),\n    \"list value\": dict(ev=lambda t, y: [1.]),\n    \"list value crossing\": dict(ev=lambda t, y: [t - .4]),\n    \"tuple value crossing\": dict(ev=lambda t, y: (t - .4,)),\n    \"two-element list crossing\": dict(ev=lambda t, y: [t - .4, 1.]),\n    \"complex value crossing\": dict(ev=lambda t, y: complex(t - .4, 1)),\n    \"complex state crossing\": dict(ev=lambda t, y: y[0] + t - .5, fun=lambda t, y: [-.5j], y0=(1j,)),\n    \"complex state real part zero\": dict(ev=lambda t, y: y[0], fun=lambda t, y: [-.5j], y0=(1j,)),\n    \"complex state imaginary crossing\": dict(ev=lambda t, y: 1j*(y[0] - .5), fun=lambda t, y: [1+0*y[0]], y0=(0j,)),\n    \"complex NaN imaginary part\": dict(ev=lambda t, y: np.complex128(complex(t - .4, nan)), terminal=True),\n    \"complex NaN real part\": dict(ev=lambda t, y: np.complex128(complex(nan, t - .4)), terminal=True),\n    \"complex finite\": dict(ev=lambda t, y: np.complex128(complex(t - .4, 1.)), terminal=True),\n    \"real NaN\": dict(ev=lambda t, y: nan if t > .3 else t - .4, terminal=True),\n    \"real control\": dict(ev=lambda t, y: t - .4, terminal=True),\n}\nnames = ['complex subclass with __float__ crossing', 'int subclass with __float__ 0 (narrow 13)', 'positive Decimal (R1 3)', 'negative Decimal', 'zero Decimal', 'array beside scalar (R1 9)', 'scalar beside array', 'object 0-d array crossing', 'object 0-d Decimal', 'np.float32 crossing', 'list value', 'list value crossing', 'tuple value crossing', 'two-element list crossing', 'complex value crossing', 'complex state crossing', 'complex state real part zero', 'complex state imaginary crossing', 'complex NaN imaginary part', 'complex finite']\nfor k in CASES:\n    if k in names:\n        run(k, **CASES[k])\n").trimEnd().split("\n"), [
    "complex subclass with __float__ crossing (0, 1.0, [[0.4]])",
    "int subclass with __float__ 0 (narrow 13) (0, 1.0, [[]])",
    "positive Decimal (R1 3) (0, 1.0, [[]])",
    "negative Decimal (0, 1.0, [[]])",
    "zero Decimal (1, 0.0, [[0.0]])",
    "array beside scalar (R1 9) (0, 1.0, [[], []])",
    "scalar beside array (0, 1.0, [[], []])",
    "object 0-d array crossing (0, 1.0, [[0.4]])",
    "object 0-d Decimal (0, 1.0, [[]])",
    "np.float32 crossing (0, 1.0, [[0.4]])",
    "list value TypeError: float() argument must be a string or a real number, not 'list'",
    "list value crossing TypeError: float() argument must be a string or a real number, not 'list'",
    "tuple value crossing TypeError: float() argument must be a string or a real number, not 'tuple'",
    "two-element list crossing TypeError: float() argument must be a string or a real number, not 'list'",
    "complex value crossing TypeError: float() argument must be a string or a real number, not 'complex'",
    "complex state crossing (0, 1.0, [[0.5]])",
    "complex state real part zero (0, 1.0, [[]])",
    "complex state imaginary crossing (0, 1.0, [[0.25]])",
    "complex NaN imaginary part (0, 1.0, [[]])",
    "complex finite (1, 0.4, [[0.4]])",
  ]);
});

// SciPy 1.18.1 integrates from 0 whatever the finite end is (design/python-deviations.md): the exact values here. From 0 the
// row "zero frequency" below has SciPy's numbers.
test("quad: weight='cos' with wvar=0 to infinity integrates from the finite end", () => {
  assert.equal(py(`
import math, warnings
from scipy.integrate import quad
inf, e, peak = math.inf, lambda x: math.exp(-abs(x)), lambda x: 1/(1 + x*x)
for name, f, a, b, exact in (("e^-x", e, 1, inf, math.exp(-1)), ("from -2", e, -2, inf, 2 - math.exp(-2)), ("reversed", e, inf, 1, -math.exp(-1)),
                             ("to -inf", e, -inf, -1, math.exp(-1)), ("to -inf, past 0", e, -inf, 2, 2 - math.exp(-2)), ("-inf reversed", e, -1, -inf, -math.exp(-1)),
                             ("1/(1+x^2)", peak, 3, inf, math.atan(1/3)), ("from 0", e, 0, inf, 1), ("to 0", e, -inf, 0, 1)):
    for w in 0, -0.:
        value, error = quad(f, a, b, weight="cos", wvar=w)
        plain = quad(f, a, b, epsrel=0)
        print(name, abs(value - exact) < 1e-8, abs(value - exact) <= error <= 1.49e-8, abs(value - plain[0]) < 1e-14, abs(error - plain[1]) < 1e-14)
print("sin", quad(e, 1, inf, weight="sin", wvar=0), quad(e, -inf, -1, weight="sin", wvar=0))
print("complex", abs(quad(lambda x: (1 + 2j)*e(x), 1, inf, weight="cos", wvar=0, complex_func=True)[0] - (1 + 2j)*math.exp(-1)) < 1e-8)
value, error, info = quad(e, 1, inf, weight="cos", wvar=0, limlst=4, full_output=1)
print(sorted(info), info["lst"], info["neval"] == quad(e, 1, inf, epsrel=0, full_output=1)[2]["neval"])
print(info["rslst"].tolist() == [value, 0, 0, 0], info["erlst"].tolist() == [error, 0, 0, 0], info["ierlst"].tolist())
with warnings.catch_warnings(record=True) as seen:
    warnings.simplefilter("always")
    quad(lambda x: 1/x, 1, inf, weight="cos", wvar=0)
    quad(lambda x: 1/x, 1, inf, epsrel=0)
print([w.category.__name__ for w in seen], seen[0].message.args == seen[1].message.args, str(seen[0].message).splitlines()[0])
r = quad(lambda x: 1/x, 1, inf, weight="cos", wvar=0, full_output=1)
print(len(r), r[2]["ierlst"][0], r[3] == str(seen[0].message))
`), `e^-x True True True True
e^-x True True True True
from -2 True True True True
from -2 True True True True
reversed True True True True
reversed True True True True
to -inf True True True True
to -inf True True True True
to -inf, past 0 True True True True
to -inf, past 0 True True True True
-inf reversed True True True True
-inf reversed True True True True
1/(1+x^2) True True True True
1/(1+x^2) True True True True
from 0 True True True True
from 0 True True True True
to 0 True True True True
to 0 True True True True
sin (0.0, 0.0) (0.0, 0.0)
complex True
['erlst', 'ierlst', 'lst', 'neval', 'rslst'] 1 True
True True [0, 0, 0, 0]
['IntegrationWarning', 'IntegrationWarning'] True The maximum number of subdivisions (50) has been achieved.
5 1 True
`);
});

// SciPy 1.18.1 forgets the sign of every complex integral with b < a (design/python-deviations.md). Here: the closed forms, and
// in every bit the two real integrals from b < a, whose sign SciPy has right.
test("quad: complex_func with reversed limits changes the sign", () => {
  assert.equal(py(`
import math, warnings
from scipy.integrate import nquad, quad
inf = math.inf
print(quad(lambda x: 1j, 1, 0, complex_func=True), quad(lambda x: 1j, 0, 1, complex_func=True)[0])
near = lambda got, exact: abs(got - exact) < 1e-8
f = lambda x: 1j*(3*x - 2)/(1 + x)**4
for full in 0, 1:
    print("review", near(quad(f, inf, 1, weight="cos", wvar=0, complex_func=True, full_output=full)[0], -1j/6))
e = lambda x: (2 - 3j)*math.exp(-abs(x))
for a, b, kw, exact in ((2, -1, {}, 2 - math.exp(-1) - math.exp(-2)), (inf, 1, {}, math.exp(-1)), (-1, -inf, {}, math.exp(-1)), (inf, -inf, {}, 2),
                        (math.pi, 0, dict(weight="sin", wvar=1), (1 + math.exp(-math.pi))/2), (inf, 0, dict(weight="sin", wvar=2), 2/5),
                        (inf, 0, dict(weight="cos", wvar=2), 1/5), (0, -inf, dict(weight="cos", wvar=2), 1/5), (0, -inf, dict(weight="sin", wvar=2), -2/5)):
    print(a, b, *kw.values(), near(quad(e, a, b, complex_func=True, **kw)[0], -(2 - 3j)*exact), near(quad(e, b, a, complex_func=True, **kw)[0], (2 - 3j)*exact))

def flat(v):
    return [flat(x) for x in v] if isinstance(v, (tuple, list)) else {k: flat(x) for k, x in v.items()} if isinstance(v, dict) else repr(v.tolist() if hasattr(v, "tolist") else v)

def ask(g, *args, **kw):
    calls = []
    with warnings.catch_warnings(record=True) as seen:
        warnings.simplefilter("always")
        r = quad(lambda x: calls.append(x) or g(x), *args, **kw)
    return r, [str(w.message) for w in seen], calls

g = lambda x: 1/(1 + x*x) + 1j*math.exp(-x*x)*(x + 2)
rows = [(2.5, .5, {}), (2.5, .5, dict(points=[1, 2])), (2.5, .5, dict(limit=1, epsabs=1e-14, epsrel=1e-14)), (inf, .5, {}), (.5, -inf, {}), (inf, -inf, {})]
rows += [(2.5, .5, dict(weight=w, wvar=v)) for w, v in (("cos", 3), ("cos", 0), ("sin", 40), ("alg", (-.5, .5)), ("alg-loga", (.3, .2)), ("alg-logb", (.3, .2)), ("alg-log", (.3, .2)), ("cauchy", 1), ("cauchy", 7))]
rows += [(a, b, dict(weight=w, wvar=v)) for a, b in ((inf, .5), (.5, -inf)) for w in ("cos", "sin") for v in (0, 2)] + [(inf, .5, dict(weight="sin", wvar=2, limlst=3))]
good, warned = 0, 0
for a, b, kw in rows:
    for full in 0, 1:
        turned, said, calls = ask(g, a, b, complex_func=True, full_output=full, **kw)
        plain, said_plain, calls_plain = ask(g, b, a, complex_func=True, full_output=full, **kw)
        re, im = ask(lambda x: g(x).real, a, b, full_output=full, **kw), ask(lambda x: g(x).imag, a, b, full_output=full, **kw)
        ok = turned[0] == complex(re[0][0], im[0][0]) == -plain[0] != 0 or kw.get("wvar") == 0 and kw["weight"] == "sin" and turned[0] == 0
        ok = ok and turned[1] == plain[1] == complex(re[0][1], im[0][1]) and said == said_plain == re[1] + im[1] and calls == calls_plain == re[2] + im[2]
        ok = ok and flat(turned[2:]) == flat(plain[2:]) and (not full or flat(turned[2]) == flat({"real": re[0][2:], "imag": im[0][2:]}))
        good, warned = good + ok, warned + bool(said)
        if not ok:
            print(a, b, kw, full, turned[:2], plain[:2], re[0][:2], im[0][:2])
print(good == 2*len(rows), warned > 0)
inner = lambda x: quad(lambda y: x + 1j*y, x, 0, complex_func=True)[0]
print("nested", near(quad(inner, 0, 1, complex_func=True)[0], -(1/3 + 1j/6)), near(quad(inner, 1, 0, complex_func=True)[0], 1/3 + 1j/6))
for ranges in [[0, 1]], [[1, 0]]:
    try:
        print(nquad(lambda x: 1j, ranges, opts={"complex_func": True}))
    except TypeError:
        print("TypeError") # (nquad compares the error estimates, in SciPy too)
`), `((-0-1j), 1.1102230246251565e-14j) 1j
review True
review True
2 -1 True True
inf 1 True True
-1 -inf True True
inf -inf True True
3.141592653589793 0 sin 1 True True
inf 0 sin 2 True True
inf 0 cos 2 True True
0 -inf cos 2 True True
0 -inf sin 2 True True
True True
nested True True
TypeError
TypeError
`);
});

// CPython 3.14.10, NumPy 2.5.1 (X86_V3), SciPy 1.18.1. Compare tuple
// reprs verbatim, including estimates much smaller than the tolerance.
// ("complex", from 1 to 0, has the sign that SciPy forgets: the test above.)
test("quad: integrate guide and QUADPACK rules, estimates and diagnostics", () => {
  assert.equal(py(`
import sys
sys.tracebacklimit = 0
import math
import warnings
import numpy as np
from scipy import special
from scipy.integrate import quad, dblquad

def integrand(t, n, x):
    return np.exp(-x*t) / t**n

def expint(n, x):
    return quad(integrand, 1, np.inf, args=(n, x))[0]

def gaussian(x):
    return np.exp(-x**2)

def row(label, f, a, b, **kw):
    try:
        with warnings.catch_warnings(record=True) as seen:
            warnings.simplefilter("always")
            r = quad(f, a, b, **kw)
        print(label, repr(r[:2]))
        if len(r) > 2:
            info = r[2]
            key = "lst" if "lst" in info else "last"
            print("neval", info["neval"], key, info[key])
            if "pts" in info:
                print(info["pts"].tolist(), info["ndin"][:-1].tolist(), info["level"][:info[key]].tolist())
            if "chebmo" in info:
                print(info["momcom"], info["nnlog"][:info[key]].tolist())
                print("reuse", repr(quad(f, a, b, wopts=(info["momcom"], info["chebmo"]), **kw)[:2]))
            if len(r) > 3:
                print(r[3].splitlines()[0])
        for w in seen:
            print(w.category.__name__, str(w.message).splitlines()[0])
    except Exception as exc:
        print(type(exc).__name__, str(exc))

row("31", lambda x: special.jv(2.5, x), 0, 4.5)
row("127", lambda x: expint(3, x), 0, np.inf)
row("150", gaussian, -np.inf, np.inf)
row("166", gaussian, -15, 15)
try:
    print("187", repr(dblquad(lambda t, x: np.exp(-x*t)/t**4, 0, np.inf, lambda x: 1, lambda x: np.inf)))
except Exception as exc:
    print(type(exc).__name__, str(exc))

row("finite", lambda x: x*x, 0, 1, full_output=1)
row("epsilon", lambda x: 1/math.sqrt(x), 0, 1, full_output=1)
row("infinite", lambda x: 1/(1+x*x), 0, np.inf, full_output=1)
row("limit", math.log, 0, 1, limit=2)
row("points", lambda x: 1/math.sqrt(abs(x-.3)), 0, 1, points=[.3, 2, .3, 0], full_output=1)
row("points flipped", lambda x: abs(x-.25), 1, 0, points=[.8, .3])
row("cos", lambda x: x*x, 0, 1, weight="cos", wvar=2, full_output=1)
row("sin", lambda x: abs(x-.3), 0, 1, weight="sin", wvar=41, full_output=1)
row("forward moments", lambda x: math.exp(-x), 0, 1, weight="cos", wvar=50)
row("oscillatory epsilon", math.sqrt, 0, 1, weight="cos", wvar=40, epsabs=1e-12, epsrel=1e-12, full_output=1)
row("fourier cos", math.exp, -np.inf, 0, weight="cos", wvar=3, full_output=1)
row("fourier sin", lambda x: 1/(1+x*x), 0, np.inf, weight="sin", wvar=1, full_output=1)
row("fourier root", lambda x: 1/math.sqrt(x) if x else 0., 0, np.inf, weight="sin", wvar=2, full_output=1)
row("cycle limit", lambda x: 1/(1+x*x), 0, np.inf, weight="sin", wvar=2, limlst=3, full_output=1)
row("alg", lambda x: 1., 0, 1, weight="alg", wvar=(-.5, .5), full_output=1)
for weight in ("alg-loga", "alg-logb", "alg-log"):
    row(weight, math.exp, 0, 1, weight=weight, wvar=(.3, .2))
row("pole", lambda x: x, 0, 1, weight="cauchy", wvar=.3, full_output=1)
row("principal value", lambda x: 1., -1, 1, weight="cauchy", wvar=0, full_output=1)
row("weighted points", math.exp, 0, 1, weight="cauchy", wvar=.3, points=[.1])
row("zero frequency", lambda x: math.exp(-x), 0, np.inf, weight="cos", wvar=0, full_output=1)
row("complex", lambda x: x+1j*x*x, 1, 0, weight="sin", wvar=2, complex_func=True)
row("endpoint", math.exp, 0, 1, weight="cauchy", wvar=1)
row("improper points", math.exp, -np.inf, 0, points=[-1])
try:
    print("half orders", [float(special.jv(v, x)) for v, x in [(1.5, 1.6125698183954031), (2.5, 4.5), (10.5, 7.2)]])
except Exception as exc:
    print(type(exc).__name__, str(exc))
`), `31 (1.1178179380783253, 7.866317216380692e-09)
127 (0.33333333325010883, 2.8604069921197956e-09)
150 (1.7724538509055159, 1.4202636780944923e-08)
166 (1.772453850905516, 8.47652117767772e-11)
187 (0.2500000000043577, 1.2983033469368098e-08)
finite (0.33333333333333337, 3.700743415417189e-15)
neval 21 last 1
epsilon (1.9999999999999984, 5.773159728050814e-15)
neval 231 last 6
infinite (1.5707963267948966, 2.5777915205519274e-10)
neval 45 last 2
limit (-0.9995732638973249, 0.36734468167664214)
IntegrationWarning The maximum number of subdivisions (2) has been achieved.
points (2.768765168078443, 2.113864638886298e-13)
neval 462 last 12
[0.0, 0.3, 1.0] [1, 1] [5, 5, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5]
points flipped (-0.31250000000000006, 3.4694469519536147e-16)
cos (0.01925093843284925, 1.0749408909337594e-15)
neval 15 last 0
0 []
reuse (0.01925093843284925, 1.0749408909337594e-15)
sin (0.02439290798482461, 8.394338449780958e-09)
neval 415 last 12
4 [11, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
reuse (0.02439290798482461, 8.394338449780958e-09)
forward moments (-0.0016717740468664955, 2.9260745854278982e-18)
oscillatory epsilon (0.015945332318743913, 8.65085780787922e-13)
neval 355 last 10
4 [9, 1, 2, 3, 4, 5, 6, 7, 8, 9]
reuse (0.015945332318743913, 8.65085780787922e-13)
fourier cos (0.10000000000000005, 5.609665345410465e-10)
neval 175 lst 5
fourier sin (0.6467611227365522, 9.457582360675755e-09)
neval 440 lst 12
fourier root (0.8862269254303535, 7.252517808531422e-09)
neval 580 lst 14
cycle limit (0.5168022791068951, 0.14514694191837757)
neval 185 lst 3
The maximum number of cycles allowed has been achieved., e.e.
alg (1.5707963267948963, 2.7533531010703882e-14)
neval 50 last 2
alg-loga (-0.7487957931779974, 5.4221255400796896e-15)
alg-logb (-1.3033926810695993, 5.70085395843456e-15)
alg-log (0.39847839464800305, 7.382837066218536e-15)
pole (1.2541893581161612, 2.220446049250313e-16)
neval 25 last 1
principal value (2.220446049250313e-16, 7.273495740812831e-13)
neval 65 last 2
weighted points (2.660009960995236, 1.3322676295501878e-15)
IntegrationWarning Break points cannot be specified when using weighted integrand.
zero frequency (1.0000000000000002, 5.842606742906004e-11)
neval 135 lst 1
complex ((-0.4353977749799916-0.3086854225496264j), (4.833886346533496e-15+3.427096634807407e-15j))
ValueError Parameter 'wvar' must not equal integration limits 'a' or 'b'.
ValueError Infinity inputs cannot be used with break points.
half orders [0.4155384329347903, 0.3660617636318584, 0.017834536686258166]
`);
});

// CPython 3.14.10, NumPy 2.5.1 (X86_V3), SciPy 1.18.1. test_quad.py runs
// the same inputs, including complete warnings, against the live oracle.
test("quad: moment workspace, half orders, nonfinite samples and weight arguments", () => {
  assert.equal(py(`
import sys
sys.tracebacklimit = 0
sys.path.insert(0, ${JSON.stringify(join(__dirname, "..", "..", "scipy-tests"))})
from _quad_checks import run
run()
`), String.raw`moments (0.01723208378880283, 0.0) 1 True float64 -0.03598791458313316
original reuse (0.01723208378880283, 0.0)
no full_output True
converted False 0.0 True
converted False 0.0 True
half order 0.44867797200534043
Bessel integral (0.8871608212456349, 1.4255834213929552e-08) float float
near pole (nan, nan) float float
IntegrationWarning 'The maximum number of subdivisions (50) has been achieved.\n  If increasing the limit yields no improvement it is advised to analyze \n  the integrand in order to determine the difficulties.  If the position of a \n  local difficulty can be determined (singularity, discontinuity) one will \n  probably gain from splitting up the interval and calling the integrator \n  on the subranges.  Perhaps a special-purpose integrator should be used.'
NaN centre (nan, nan) float float
315 11 ('The occurrence of roundoff error is detected, which prevents \n  the requested tolerance from being achieved.  The error may be \n  underestimated.',)
NaN throughout (nan, nan) float float
IntegrationWarning 'The occurrence of roundoff error is detected, which prevents \n  the requested tolerance from being achieved.  The error may be \n  underestimated.'
overflow (nan, nan) float float
IntegrationWarning 'The occurrence of roundoff error is detected, which prevents \n  the requested tolerance from being achieved.  The error may be \n  underestimated.'
range (0.5, 4.163336342344337e-15) float float
index (0.8414709848078964, 9.342204618877319e-15) float float
float maxp1 TypeError 'float' object cannot be interpreted as an integer
empty wopts IndexError tuple index out of range
float momcom TypeError 'float' object cannot be interpreted as an integer
flat moments ValueError object of too small depth for desired array
extra option (-0.05440211108893698, 0.0) float float
`);
});

test("solve_ivp: an event that returns one array updated in place finds its root", () => {
  // SciPy 1.18.1 stores the array itself, so every stored value is the same and it reports no event. exp(-t) = 1/4 at
  // t = ln 4.
  assert.equal(py(`
import math
import numpy as np
from scipy.integrate import solve_ivp
buf=np.zeros(())
def reused(t,y):
    buf[...]=y[0]-.25
    return buf
r=solve_ivp(lambda t,y:-y,(0,3),np.array([1.]),events=reused,rtol=1e-10,atol=1e-12)
print(len(r.t_events[0]),abs(float(r.t_events[0][0])-math.log(4))<1e-9)
`), "1 True\n");
});
