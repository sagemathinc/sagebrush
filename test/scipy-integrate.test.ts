import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

// lib/scipy/integrate.py where it is not SciPy (scipy-tests/ compares the
// rest with SciPy itself): what it does not implement raises an error, never
// a plausible answer. LSODA failures preserve defined partial results and
// fill undefined rows and optional slots deterministically.
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });

test("odeint: an empty diagnostic grid raises before any callback", () => {
  assert.equal(py(`
from scipy.integrate import odeint
calls=[]
def rhs(y,t):
    calls.append(t)
    return [-.75*y[0]]
print(odeint(rhs,1.25,[]).shape,len(calls))
try:
    odeint(rhs,1.25,[],full_output=True)
except ValueError as exc:
    print(type(exc).__name__,str(exc),len(calls))
else:
    raise RuntimeError("empty diagnostic grid was accepted")
print(odeint(rhs,1.25,[0.],full_output=True)[0].tolist(),len(calls))
`), "(0, 1) 0\nValueError negative dimensions are not allowed 0\n[[1.25]] 0\n");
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

test("scipy.integrate: unimplemented options raise NotImplementedError", () => {
  const out = py(`
import numpy as np
from scipy.integrate import odeint, solve_ivp, quad
f = lambda y, t: [-y[0]]
cases = [
    lambda: odeint(f, [1.0], [0, 1], ml=1, mu=1),
    lambda: solve_ivp(lambda t, y: -y, [0, 1], [1.0], method="Radau"),
    lambda: solve_ivp(lambda t, y: -y, [0, 1], [1.0], method="BDF"),
    lambda: solve_ivp(lambda t, y: -y, [0, 1], [1.0], method="LSODA"),
    lambda: quad(lambda x: x, 0, 1, points=[0.5]),
    lambda: quad(lambda x: x, 0, 1, weight="cos", wvar=2),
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
    "NotImplementedError solve_ivp: method='Radau' (an implicit method for stiff problems)",
    "NotImplementedError solve_ivp: method='BDF' (an implicit method for stiff problems)",
    "NotImplementedError solve_ivp: method='LSODA' (an implicit method for stiff problems)",
    "NotImplementedError quad: points (QUADPACK's QAGP)",
    "NotImplementedError quad: weight='cos' (QUADPACK's weighted rules)",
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

test("solve_ivp: a NaN derivative ends the run (status -1), and a derivative that doesn't broadcast to y0's shape is refused", () => {
  const out = py(`
import numpy as np
from scipy.integrate import solve_ivp, ode
s = solve_ivp(lambda t, y: [float("nan")], (0.0, 0.25), [1.0])
print(s.status, s.success)
try:
    solve_ivp(lambda t, y: np.array([[-float(y[0]), 1.0]]), (0.0, 0.25), [1.0])
except ValueError as e:
    print("ValueError", e)
o = ode(lambda t, y: np.array([[1.0], [-2.0]])).set_integrator("vode")
o.set_initial_value([10.0, 20.0], 0.0)
try:
    o.integrate(1.0)
except ValueError as e:
    print("ValueError", e)
`);
  assert.equal(out, [
    "-1 False",
    "ValueError solve_ivp: the function returned an array of shape (1, 2); it must broadcast to the shape of y0, (1,)",
    "ValueError ode: the function returned an array of shape (2, 1); it must have the shape of y0, (2,)",
    "",
  ].join("\n"));
});

test("solve_ivp and ode: a derivative returned as a (1, n) row is broadcast into y0's shape, as SciPy's solvers (#5548)", () => {
  const out = py(`
import numpy as np
from scipy.integrate import solve_ivp, ode
for m in ["RK45", "RK23", "DOP853"]:
    print(m, solve_ivp(lambda t, y: np.array([[1.0, -2.0]]), (0.0, 1.0), [10.0, 20.0], method=m).y[:, -1].round(10).tolist())
print(solve_ivp(lambda t, y: np.array([[[1.0, -2.0]]]), (0.0, 1.0), [10.0, 20.0]).y[:, -1].round(10).tolist())
print(solve_ivp(lambda t, y: np.array([1.0]), (0.0, 1.0), [10.0, 20.0]).y[:, -1].round(10).tolist())
print(solve_ivp(lambda t, y: np.array([[-1.0]]), (0.0, 0.25), [1.0]).y[:, -1].round(10).tolist())
for name in ["dopri5", "dop853"]:
    o = ode(lambda t, y: np.array([[1.0, -2.0]])).set_integrator(name)
    o.set_initial_value([10.0, 20.0], 0.0)
    print(name, o.integrate(1.0).round(10).tolist())
`);
  assert.equal(out, [
    "RK45 [11.0, 18.0]",
    "RK23 [11.0, 18.0]",
    "DOP853 [11.0, 18.0]",
    "[11.0, 18.0]",
    "[11.0, 21.0]",
    "[0.75]",
    "dopri5 [11.0, 18.0]",
    "dop853 [11.0, 18.0]",
    "",
  ].join("\n"));
});

test("solve_ivp gives the initial step's second call y with f0's leading axes; ode keeps its integrators' rules (#8852 review)", () => {
  const out = py(`
import warnings
import numpy as np
from scipy.integrate import solve_ivp, ode
seen = []
solve_ivp(lambda t, y: (seen.append(y.shape), np.array([[[1.0, -2.0]]]))[1], (0.0, 1.0), [10.0, 20.0])
print(seen[:3])
seen = []
solve_ivp(lambda t, y: (seen.append(y.shape), np.array([[1.0, -2.0]]))[1], (0.0, 1.0), [10.0, 20.0], first_step=0.1)
print(seen[:3])
try:
    solve_ivp(lambda t, y: np.array([[float(y[1]), -float(y[0])]]), (0.0, 1.0), [10.0, 20.0])
except IndexError:
    print("IndexError")
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    print(solve_ivp(lambda t, y: 1.0, (0.0, 1.0), [10.0, 20.0], _who="odeint").y[:, -1].round(10).tolist())
    print(str(w[0].message))
for name, r in [("vode", np.array([[1.0, -2.0]])), ("lsoda", np.array([[1.0, -2.0]])), ("dopri5", np.array([1.0])),
                ("dop853", np.array([[1.0]])), ("dopri5", np.array([[1j, -2.0]])), ("dop853", np.array([["1", "-2"]])),
                ("dopri5", np.array([[1.0], [-2.0]]))]:
    o = ode(lambda t, y, r=r: r).set_integrator(name)
    o.set_initial_value([10.0, 20.0], 0.0)
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            print(name, o.integrate(1.0).round(10).tolist())
    except (TypeError, ValueError) as e:
        print(name, type(e).__name__, e)
`);
  assert.equal(out, [
    "[(2,), (1, 1, 2), (2,)]",
    "[(2,), (2,), (2,)]",
    "IndexError",
    "[11.0, 21.0]",
    "The following arguments have no effect for a chosen solver: `_who`.",
    "vode ValueError ode: the function returned an array of shape (1, 2); it must have the shape of y0, (2,)",
    "lsoda ValueError ode: the function returned an array of shape (1, 2); it must have the shape of y0, (2,)",
    "dopri5 ValueError ode: the function returned an array of shape (1,); it must have the shape of y0, (2,)",
    "dop853 ValueError ode: the function returned an array of shape (1, 1); it must have the shape of y0, (2,)",
    "dopri5 TypeError ode: the function returned an array of dtype complex128; dopri5 and dop853 need real numbers",
    "dop853 TypeError ode: the function returned an array of dtype <U2; dopri5 and dop853 need real numbers",
    "dopri5 [11.0, 18.0]",
    "",
  ].join("\n"));
});
