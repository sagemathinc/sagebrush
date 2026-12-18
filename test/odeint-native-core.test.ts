import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { join } from "node:path";

// scipy.integrate.odeint's native LSODA core (src/runtime/odeint.ts, #4276) against the Python port it mirrors
// (lib/scipy/_lsoda.py with CORE = "python"), the unpacking fast path for a 1-d ndarray (x, y, z = Y) and the short
// float64 time grid. Deterministic checks only: the per-call cost is measured by hand with bench/odeint/percall_ratio.py.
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
  // (the cases reach the paths that matter: a BDF switch, Dfun, tcrit, failures, conversions, #10930's edges)
  for (const name of ["vdp mu=1000 switches", "robertson Dfun", "tcrit several, descending", "excess work mxstep=20", "raises at call 7", "wrong size return", "n=10 stiff mxords=0 (workspace insufficient at the switch)", "delay dt=0.1",
    // (#10930's LSODA edge cases, scipy-odeint-lsoda-edges.test.ts)
    "edge mxstep across tcrit 3", "edge tcrit at t0 3", "edge 1e-170 span hmax 2", "edge tcrit = tout a=1.0 k=8 tcrit=True", "edge subnormal hmax", "edge mxstep=1099511627776"]) {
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
def admit(n,dense,reserved=0):
    events.append((n,dense,calls[0] > 0))
    return original_admit(n,dense,reserved)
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
for a in (np.array(["ab", "c"]), np.array([1, "x"], dtype=object), np.array([[1.0], [2.0]])):
    p, q = a
    print([type(v).__name__ for v in (p, q)] == [type(v).__name__ for v in list(a)], repr(p), repr(q))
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
    "True np.str_('ab') np.str_('c')",
    "True 1 'x'",
    "True array([1.]) array([2.])",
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

// (a Stop and the page's flush request during a solve: the shared interrupt word's bits, set from the right-hand side
// or Dfun as the page sets them; the stream clock held, so only the request sends output. Both cores, as the port
// polls after each call: a KeyboardInterrupt inside odeint, the next Python loop untouched; the call's output sent
// before the next call, the request taken)
test("odeint: Stop in the right-hand side or Dfun interrupts the solve, and a flush request sends the output at once, on both cores", () => {
  const dist = join(__dirname, "..");
  const script = `
const C = require(${JSON.stringify(dist + "/src/compile.js")});
const I = require(${JSON.stringify(dist + "/src/runtime/interrupt.js")});
const BI = require(${JSON.stringify(dist + "/src/runtime/builtins.js")});
const fs = require("node:fs");
let writes = 0;
const write = fs.writeSync;
fs.writeSync = (fd, data, ...rest) => { if (fd === 1) { writes++; return typeof data === "string" ? Buffer.byteLength(data) : data.length; } return write(fd, data, ...rest); };
Promise.resolve(C.initParser && C.initParser()).then(() => {
  C.R.importModule("sys").path.push(C.libDir());
  const B = C.R.importModule("builtins");
  B._stop = () => { I.requestCtrlC(); return null; };
  B._flushreq = () => { Atomics.or(I.INTR, 0, I.INTR_FLUSH); return null; };
  B._writes = () => writes;
  B._word = () => Atomics.load(I.INTR, 0);
  BI.setStreamClock(() => 0);
  const out = [];
  for (const core of ["python", "native"]) {
    C.execModule(\`
import builtins
from scipy import _lsoda
from scipy.integrate import odeint
_lsoda.CORE = "\${core}"
def solve(f):
    try:
        f()
        where = "returned"
    except KeyboardInterrupt:
        where = "KeyboardInterrupt"
    after = "loop"
    try:
        for i in range(3):
            pass
    except KeyboardInterrupt:
        after = "KeyboardInterrupt in the loop"
    return where + ", " + after
n = [0]
def rhs(y, t):
    n[0] += 1
    if n[0] == 2:
        builtins._stop()
    return [1.]
r1 = solve(lambda: odeint(rhs, [0.], [0., .1], h0=.1))
def jac(y, t):
    builtins._stop()
    return [[-1000.]]
r2 = solve(lambda: odeint(lambda y, t: [-1000*y[0]], [1.], [0., 1.], Dfun=jac))
seen = []
def talk(y, t):
    print("progress", end="")
    if not seen:
        builtins._flushreq()
    seen.append(builtins._writes())
    return [1.]
w = builtins._writes()
odeint(talk, [0.], [0., 1.], hmax=.1)
builtins._out = "%s: %s; %s; %d calls, writes before calls 1-3 %s, request %s" % (_lsoda.CORE, r1, r2, len(seen), [s - w for s in seen[:3]], "pending" if builtins._word() & 16 else "taken")
\`, "<stop>", "__main__");
    out.push(C.R.importModule("builtins")._out);
    Atomics.and(I.INTR, 0, 0);
  }
  process.stderr.write(JSON.stringify(out));
});
`;
  const r = spawnSync(process.execPath, ["-e", script], { encoding: "utf8", timeout: 120_000, killSignal: "SIGKILL" });
  const got = JSON.parse(r.stderr.trim().split("\n").pop()!);
  const want = ": KeyboardInterrupt, loop; KeyboardInterrupt, loop; 13 calls, writes before calls 1-3 [0, 1, 1], request taken";
  assert.deepEqual(got, ["python" + want, "native" + want]);
});
