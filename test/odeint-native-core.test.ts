import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

// scipy.integrate.odeint's native LSODA core (src/runtime/odeint.ts, #4276) against the Python port it mirrors
// (lib/scipy/_lsoda.py with CORE = "python"), the unpacking fast path for a 1-d ndarray (x, y, z = Y) and the short
// float64 time grid, and the per-call cost.
const cli = join(__dirname, "../src/cli.js");
const py = (code: string) => execFileSync(process.execPath, [cli, "-c", code], { encoding: "utf8", timeout: 280_000, killSignal: "SIGKILL" });

test("odeint: the native core and the Python port agree bit for bit on every case (results, infodict, warnings, errors, each call's t and y)", { timeout: 300_000 }, () => {
  const out = execFileSync(process.execPath, [cli, join(__dirname, "../../test/odeint_native_cases.py")], {
    encoding: "utf8", timeout: 280_000, killSignal: "SIGKILL", maxBuffer: 64 * 1024 * 1024,
  });
  const lines = out.trim().split("\n");
  const last = lines.pop()!;
  assert.match(last, /^ok \d+$/);
  assert.equal(lines.length, Number(last.split(" ")[1]));
  for (const line of lines) assert.match(line, /^same /, line);
  // (the cases reach the paths that matter: a BDF switch, Dfun, tcrit, failures, conversions)
  for (const name of ["vdp mu=1000 switches", "robertson Dfun", "tcrit several, descending", "excess work mxstep=20", "raises at call 7", "wrong size return", "n=10 stiff mxords=0 (workspace insufficient at the switch)", "delay dt=0.1"]) {
    assert.ok(lines.some((l) => l.startsWith("same " + name)), name);
  }
});

test("odeint: the native core runs by default, and the dense workspace is admitted at the first BDF switch, after RHS calls", () => {
  assert.equal(py(`
from scipy import _lsoda
from scipy.integrate import odeint
original_call,original_admit=_lsoda._lsoda,_lsoda._admit_workspace
port=[]
events=[]
calls=[0]
def call(*a):
    port.append(1)
    return original_call(*a)
def admit(n,dense):
    events.append((n,dense,calls[0] > 0))
    return original_admit(n,dense)
def rhs(y,t):
    calls[0]+=1
    return [-1000*y[0]]
_lsoda._lsoda,_lsoda._admit_workspace=call,admit
try:
    odeint(rhs,[1.],[0.,1.])
finally:
    _lsoda._lsoda,_lsoda._admit_workspace=original_call,original_admit
print(_lsoda.CORE,len(port),events)
`), "native 0 [(1, False, False), (1, True, True)]\n");
});

test("x, y, z = a for a 1-d ndarray: the elements __iter__ gives, its errors otherwise", () => {
  assert.equal(py(`
import numpy as np, struct
def show(v):
    return type(v).__name__ + ":" + (struct.pack("<d", float(v)).hex() if isinstance(v, (float, np.floating)) else repr(v))
f32 = np.frombuffer(bytes.fromhex("0100c07f0000803f"), dtype=np.float32)
for a in (np.array([1.5, -0.0, np.nan]), np.arange(6.0)[::2], np.array([1, 2, 3]), np.array([True, False, True]), np.array([1, 2, 3], dtype=np.uint8),
          np.array([1+2j, 3, 4]), np.concatenate([f32, f32[:1]])):
    x, y, z = a
    print([show(v) for v in (x, y, z)] == [show(v) for v in list(a)], [type(v).__name__ for v in (x, y, z)])
f, = np.array([2.0])
print(show(f))
for bad in (np.array([1.0, 2.0]), np.array([1.0, 2.0, 3.0, 4.0]), np.array(1.0), np.zeros((3, 1))):
    try:
        x, y, z = bad
        print("unpacked", x.shape if hasattr(x, "shape") else x)
    except (ValueError, TypeError) as e:
        print(type(e).__name__, e)
x, *rest = np.array([1.0, 2.0, 3.0])
print(show(x), [show(v) for v in rest])
`), [
    "True ['float64', 'float64', 'float64']",
    "True ['float64', 'float64', 'float64']",
    "True ['int64', 'int64', 'int64']",
    "True ['bool', 'bool', 'bool']",
    "True ['uint8', 'uint8', 'uint8']",
    "True ['complex128', 'complex128', 'complex128']",
    "True ['float32', 'float32', 'float32']",
    "float64:0000000000000040",
    "ValueError not enough values to unpack (expected 3, got 2)",
    "ValueError too many values to unpack (expected 3)",
    "TypeError iteration over a 0-d array",
    "unpacked (1,)",
    "float64:000000000000f03f ['float64:0000000000000040', 'float64:0000000000000840']",
    "",
  ].join("\n"));
});

test("odeint: a short time list of np.float64s gives the float64 grid's results; its errors are unchanged", () => {
  assert.equal(py(`
import numpy as np
from scipy.integrate import odeint
calls = []
def rhs(y, t):
    calls.append(t)
    return [-y[0] * np.cos(t)]
g = np.arange(0.0, 1.0, 0.1)
same = True
for a, b in zip(g[:-1], g[1:]):
    calls.clear()
    r1, i1 = odeint(rhs, [1.0], [a, b], full_output=True)
    c1 = list(calls); calls.clear()
    r2, i2 = odeint(rhs, [1.0], np.array([a, b]), full_output=True)
    same = same and r1.tobytes() == r2.tobytes() and c1 == calls and all(i1[k].tobytes() == i2[k].tobytes() for k in ("hu", "nfe", "nst"))
print(same)
print(odeint(rhs, [1.0], [np.float64(0.0), 0.5, np.float64(1.0)]).tobytes() == odeint(rhs, [1.0], np.array([0.0, 0.5, 1.0])).tobytes())
print(odeint(rhs, [1.0], [0, np.float64(1.0)]).tobytes() == odeint(rhs, [1.0], np.array([0.0, 1.0])).tobytes())
for t in ([np.float64(1.0), np.float64(0.0), np.float64(2.0)], [np.float64(0.0), np.float64(np.nan)]):
    try:
        odeint(rhs, [1.0], t)
    except ValueError as e:
        print(e)
`), "True\nTrue\nTrue\n" + "The values in t must be monotonically increasing or monotonically decreasing; repeated values are allowed.\n".repeat(2));
});

// The issue's "Done when" asks for a timing test. Machine-independent: a solve's time per right-hand side call
// against the right-hand side alone, the same function on an ndarray as many times, in the same process. On master
// with the Python port this was about 14x (15.1 us against 1.1 us per call); the native core gives about 1.8x
// (1.44 us against 0.79 us; numlead2, Dec 11). CPython with SciPy 1.18.1 is 1.7x (1.83 against 1.10).
test("odeint timing: a Lorenz solve costs at most 4x its right-hand side's own time per call", { timeout: 120_000 }, () => {
  const out = py(`
import time
import numpy as np
from scipy.integrate import odeint
calls = [0]
def lorenz(X, t, s, r, b):
    calls[0] += 1
    x, y, z = X
    return [s*(y-x), x*(r-z)-y, x*y-b*z]
t = np.linspace(0, 40, 4001)
best = 1e9
for _ in range(5):
    calls[0] = 0
    t0 = time.perf_counter()
    odeint(lorenz, [1.0, 1.0, 1.0], t, args=(10.0, 28.0, 8/3), rtol=1e-9, atol=1e-11, mxstep=50000)
    best = min(best, time.perf_counter() - t0)
n = calls[0]
X = np.array([1.0, 2.0, 3.0])
body = 1e9
for _ in range(5):
    t0 = time.perf_counter()
    for i in range(n):
        lorenz(X, 0.0, 10.0, 28.0, 8/3)
    body = min(body, time.perf_counter() - t0)
print(n, best / body)
`).trim().split(" ");
  const ratio = Number(out[1]);
  assert.ok(Number(out[0]) > 10_000, out.join(" "));
  assert.ok(ratio <= 4, `odeint per call is ${ratio.toFixed(2)}x the right-hand side's own time`);
});
