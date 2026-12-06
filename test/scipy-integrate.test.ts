import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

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
with warnings.catch_warnings(record=True):
    warnings.simplefilter("always")
    sol,info=odeint(lambda y,t: [-y[0]],[1.],[0.,1.,2.],tcrit=[1.5,1.7],full_output=True)
print(sol[1].tolist()==sol[2].tolist(),info["tcur"][0]==info["tcur"][1],info["nfe"].tolist())
`);
  assert.equal(out, [
    "[[1.0], [1.0]] 0 0 0 0 1 ODEintWarning",
    "[[1.0], [1.0]] 0 0 0 0 1 ODEintWarning",
    "[[1.0], [1.0]] 0 0 0 0 1 ODEintWarning",
    "[[1.0], [1.0]] 36 21 0 1 1 ODEintWarning",
    "True True [53, 53]", "",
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

test("solve_ivp: a NaN derivative ends the run (status -1), and a one-value state's 2-D derivative is refused", () => {
  const out = py(`
import numpy as np
from scipy.integrate import solve_ivp
s = solve_ivp(lambda t, y: [float("nan")], (0.0, 0.25), [1.0])
print(s.status, s.success)
try:
    solve_ivp(lambda t, y: np.array([[-float(y[0])]]), (0.0, 0.25), [1.0])
except ValueError as e:
    print("ValueError", e)
`);
  assert.equal(out, [
    "-1 False",
    "ValueError solve_ivp: the function returned an array of shape (1, 1); it must have the shape of y0, (1,)",
    "",
  ].join("\n"));
});
