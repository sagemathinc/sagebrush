import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], {
  encoding: "utf8", timeout: 120_000, killSignal: "SIGKILL",
});

// These are master-parity contracts, deliberately outside SciPy count parity.
test("odeint: tcrit bounds every RHS call in either direction", () => {
  assert.equal(py(`
import numpy as np
from scipy.integrate import odeint
for grid,y0,critical in (([1.6,1.2,0.],[1.6],[0.]),([0.,.4,1.6],[0.],[1.6])):
    calls=[]
    def rhs(y,t):
        calls.append(t)
        if not 0. <= t <= 1.6:
            raise ValueError("outside the critical interval")
        return [1.]
    result=odeint(rhs,y0,grid,tcrit=critical)
    print(bool(calls),all(0. <= t <= 1.6 for t in calls),bool(np.max(np.abs(result[:,0]-np.array(grid))) < 1e-10))
`), "True True True\nTrue True True\n");
});

test("odeint: an h0 clamped to tcrit does not round past it (#5014)", () => {
  // 1 + (0.1 - 1) == 0.09999999999999998, just beyond tcrit=0.1.
  assert.equal(py(`
from scipy.integrate import odeint
for grid,h0,critical in (([1.,.1],-2.,[.1]),([0.,.9],2.,[.9])):
    calls=[]
    def rhs(y,t):
        calls.append(t)
        return [1.]
    result=odeint(rhs,[1.],grid,h0=h0,tcrit=critical)
    lo,hi=sorted(grid)
    print(all(lo <= t <= hi for t in calls),abs(float(result[-1,0])-(1.+grid[1]-grid[0])) < 1e-12)
`), "True True\nTrue True\n");
});

test("odeint: the shortened first step returns the state at tcrit, and tiny times do not underflow the check", () => {
  // The step ends 7.5e-16 short of tcrit; with slope 2**52 the state there is
  // 3.5, not the exact 0.125. 1e-157 * -1e-154 underflows to -0.0.
  assert.equal(py(`
from scipy.integrate import odeint
for slope,y0,grid,h0,critical,atol in (
        (2.**52,4053239664633446.5,[1.,.1],-2.,[.1],1e-12),
        (2.**52,-4053239664633446.5,[-1.,-.1],2.,[-.1],1e-12),
        (1e154,1.,[1e-154,1e-157],-2e-154,[1e-157],1.49012e-8),
        (1e180,0.,[0.,1e-180],2e-180,[1e-180],1.49012e-8)):
    calls=[]
    def rhs(y,t):
        calls.append(t)
        return [slope]
    result=odeint(rhs,[y0],grid,h0=h0,tcrit=critical,atol=atol)
    lo,hi=sorted(grid)
    print(all(lo <= t <= hi for t in calls),float(result[-1,0]))
`), "True 0.125\nTrue -0.125\nTrue 0.0010000000000000271\nTrue 1.0\n");
});

test("odeint: outputs between the shortened first step's end and tcrit come from its polynomial", () => {
  // The first step ends at -0.10000000000000075; the outputs before tcrit=-0.1
  // are not the state at tcrit (-0.125). -2.375 is the exact value (and SciPy's).
  assert.equal(py(`
from scipy.integrate import odeint
for sign,grid in ((1.,[-1.,-.1000000000000005]),(-1.,[1.,.1000000000000005]),
                  (1.,[-1.,-.1000000000000005,-.1000000000000003,-.1,.5])):
    calls=[]
    def rhs(y,t):
        calls.append(t)
        return [2.**52]
    result,info=odeint(rhs,[-sign*4053239664633446.5],grid,h0=2.*sign,tcrit=[-.1*sign],atol=1e-12,full_output=True)
    print(all((t-grid[0])*sign >= 0. for t in calls),[float(v) for v in result[1:4,0]],info['message'])
`), "True [-2.375] Integration successful.\nTrue [2.375] Integration successful.\nTrue [-2.375, -1.4375, -0.125] Integration successful.\n");
});

test("odeint: float, NumPy scalar and zero-dimensional y0 normalize before callbacks", () => {
  assert.equal(py(`
import numpy as np
from scipy.integrate import odeint
shapes=[]
def rhs(y,t):
    shapes.append(y.shape)
    return -y
reference=odeint(rhs,[1.],[0.,.1])
for initial in (1.,np.float64(1.),np.array(1.)):
    result=odeint(rhs,initial,[0.,.1])
    print(result.shape,bool(np.array_equal(result,reference)),all(shape == (1,) for shape in shapes))
`), "(2, 1) True True\n(2, 1) True True\n(2, 1) True True\n");
});

// (the Python port's own storage, so it runs with CORE = "python"; the native core's admission at the switch is
// checked in odeint-native-core.test.ts)
test("odeint: dense workspace is absent in Adams and admitted at its first BDF switch", () => {
  assert.equal(py(`
from scipy import _lsoda
from scipy.integrate import odeint
_lsoda.CORE="python"
original_call,original_admit=_lsoda._lsoda,_lsoda._admit_workspace
states=[]
events=[]
def call(st,f,y,t,tout,itask,istate,opt,tcrit,yh,ewt,savf,acor,wm,ipiv):
    if istate == 1:
        if len(wm) != 0 or len(ipiv) != 0:
            raise RuntimeError("dense storage allocated before method selection")
    states.append(st)
    return original_call(st,f,y,t,tout,itask,istate,opt,tcrit,yh,ewt,savf,acor,wm,ipiv)
def admit(n,dense,reserved=0):
    if dense:
        events.append((states[-1].meth,states[-1].nst > 0))
    return original_admit(n,dense,reserved)
_lsoda._lsoda,_lsoda._admit_workspace=call,admit
try:
    odeint(lambda y,t:[-1000*y[0]],[1.],[0.,1.])
finally:
    _lsoda._lsoda,_lsoda._admit_workspace=original_call,original_admit
print(events)
`), "[(2, True)]\n");
});

test("odeint: a large nonstiff zero system needs no dense matrix", { timeout: 120_000 }, () => {
  assert.equal(py(`
import numpy as np
from scipy.integrate import odeint
n=23161
sol,info=odeint(lambda y,t:np.zeros_like(y),np.zeros(n),[0.,.1],h0=.1,full_output=True)
print(sol.shape,bool(np.all(sol == 0)),info['message'])
print(info['lenrw'] == max(20+13*n,22+6*n+n*n)+3*n,info['leniw'] == 20+n)
`), "(2, 23161) True Integration successful.\nTrue True\n");
});

test("odeint: the dense admission predicate rejects before a small controlled allocation", () => {
  assert.equal(py(`
from scipy import _lsoda
from scipy.integrate import odeint
limit=_lsoda._WORKSPACE_LIMIT
calls=[0]
def rhs(y,t):
    calls[0]+=1
    return [-1000*v for v in y]
_lsoda._WORKSPACE_LIMIT=2000
try:
    try:
        odeint(rhs,[1.]*12,[0.,1.])
    except MemoryError as exc:
        print(calls[0] > 0,exc.fixed,exc.need_bytes == 3000+8*2*12,exc.limit_bytes == 2000)
    else:
        raise RuntimeError("dense admission predicate failed")
finally:
    _lsoda._WORKSPACE_LIMIT=limit
print(odeint(lambda y,t:[0.],[1.],[0.,.1]).tolist())
`), "True True True True\n[[1.0], [1.0]]\n");
});

test("odeint: the workspace and the outputs are admitted together, at the start and at the BDF switch", () => {
  assert.equal(py(`
import numpy as np
from scipy import _lsoda
from scipy.integrate import odeint
saved=_lsoda._WORKSPACE_LIMIT
calls=[0]
def stiff(y,t):
    calls[0]+=1
    return [-1000*v for v in y]
def run(cap,rhs,y0,grid,full_output=False):
    calls[0]=0
    _lsoda._WORKSPACE_LIMIT=cap
    try:
        odeint(rhs,y0,grid,full_output=full_output)
    except MemoryError as exc:
        return (calls[0] > 0,exc.need_bytes,"outputs" in str(exc))
    finally:
        _lsoda._WORKSPACE_LIMIT=saved
    return "admitted"
# n=12, two rows: dense scratch 3000 bytes, the result 192, the infodict 52.
print(run(3100,stiff,[1.]*12,[0.,1.]))
print(run(3192,stiff,[1.]*12,[0.,1.]))
print(run(3200,stiff,[1.]*12,[0.,1.]))
print(run(3200,stiff,[1.]*12,[0.,1.],True))
print(run(3244,stiff,[1.]*12,[0.,1.],True))
# Adams: 240 bytes of scratch for one state, 1600 for 200 rows; no RHS call.
def zero(y,t):
    calls[0]+=1
    return [0.]
print(run(1000,zero,[1.],np.linspace(0.,1.,200)))
print(run(1840,zero,[1.],np.linspace(0.,1.,200)))
sol,info=odeint(stiff,[1.]*3,np.linspace(0.,1.,7),full_output=True)
print(_lsoda._output_bytes(3,7,True) == sol.nbytes+sum(v.nbytes for v in info.values() if isinstance(v,np.ndarray)),
      _lsoda._output_bytes(3,7,False) == sol.nbytes)
`), "(True, 3192, True)\nadmitted\nadmitted\n(True, 3244, True)\nadmitted\n(False, 1840, True)\nadmitted\nTrue True\n");
});

test("odeint: an oversized stiff matrix is refused at the switch before allocation", {
  skip: process.env.SAGEBRUSH_FULL_TIER !== "true", timeout: 120_000,
}, () => {
  assert.equal(py(`
import numpy as np
from scipy import _lsoda
from scipy.integrate import odeint
original=_lsoda._admit_workspace
events=[]
calls=[0]
def admit(n,dense,reserved=0):
    events.append((dense,calls[0] > 0))
    return original(n,dense,reserved)
def rhs(y,t):
    calls[0]+=1
    return -1000*y
_lsoda._admit_workspace=admit
try:
    try:
        odeint(rhs,np.ones(24000),[0.,1.])
    except MemoryError as exc:
        print(exc.fixed,exc.need_bytes > exc.limit_bytes,exc.limit_bytes == 2**32)
    else:
        raise RuntimeError("oversized BDF matrix was admitted")
finally:
    _lsoda._admit_workspace=original
print(events)
`), "True True True\n[(False, False), (True, True)]\n");
});

test("odeint: the work vector and the outputs count at the real cap's switch", {
  skip: process.env.SAGEBRUSH_FULL_TIER !== "true", timeout: 120_000,
}, () => {
  assert.equal(py(`
import numpy as np
from scipy.integrate import odeint
calls=[0]
def rhs(y,t):
    calls[0]+=1
    return -1000*y
# Dense scratch with y 4,294,419,960 bytes and three result rows 555,840:
# over 2**32 only together.
try:
    odeint(rhs,np.ones(23160),[0.,.5,1.])
except MemoryError as exc:
    print(calls[0] > 0,exc.fixed,exc.need_bytes,exc.limit_bytes == 2**32)
else:
    raise RuntimeError("the combined boundary was admitted")
`), "True True 4294975800 True\n");
});
