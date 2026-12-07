import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// lib/scipy/integrate.py's bridge between an integrator and a right-hand side (_wrap_fun): a float64 return of the
// state's n values, or a 0-d one, becomes its list of floats in one runtime call (_numpy.rhs_floats).
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });

test("the integrators' right-hand side bridge: a float64 return of the state's size or 0-d in one runtime call, the general path's values", () => {
  // (each return converted by _numpy.rhs_floats is compared with the general conversion's list (asarray, the broadcast
  // or reshape of a 0-d array, tolist), and what it refuses goes on to the general path: another dtype, a wrong shape,
  // odeint's 0-d return for more than one value)
  const out = py(`
import numpy as np, struct, _numpy
pay = struct.unpack(">d", bytes.fromhex("fff8000000000042"))[0]
def general(r, n, odeint):
    a = np.asarray(r, dtype=float)
    if a.shape != (n,):
        a = a.reshape(n) if odeint else np.broadcast_to(a.reshape(()), (n,))
    return a.tolist()
hx = lambda xs: [struct.pack("<d", v).hex() for v in xs]
bad = 0
for r, n in [(np.array([1.5, -0.0]), 2), (np.array(pay), 3), (np.array(2.0), 1), (np.array([5e-324]), 1),
             (np.arange(6.0)[::2], 3)]:
    for odeint in (False, True):
        got = _numpy.rhs_floats(r, n, odeint)
        # (every case here is one it takes, but odeint's 0-d for n > 1)
        if got is None:
            bad += not (odeint and r.ndim == 0 and n > 1)
            continue
        if hx(got) != hx(general(r, n, odeint)) or type(got) is not list or {type(v) for v in got} != {float}:
            bad += 1
z = np.frombuffer(bytes.fromhex("0000000000000000efbe00000000f87f"), dtype=np.float64)[1:].reshape(())
v = np.frombuffer(bytes.fromhex("efbe00000000f87f" * 3), dtype=np.float64)
for _ in range(3000):
    if hx(_numpy.rhs_floats(z, 3, False)) != ["efbe00000000f87f"] * 3 or hx(_numpy.rhs_floats(v, 3, False)) != ["efbe00000000f87f"] * 3:
        bad += 1
print(bad)
print([_numpy.rhs_floats(r, n, o) for r, n, o in [(np.array([1, 2]), 2, False), (np.array([1.0]), 2, False),
       (np.array([[1.0, 2.0]]), 2, False), (np.array(1.0), 2, True), (np.float64(1.0), 1, False), ([1.0], 1, False)]])
from scipy.integrate import odeint, solve_ivp
seen = []
orig = _numpy.rhs_floats
_numpy.rhs_floats = lambda *a: seen.append(orig(*a) is not None) or orig(*a)
r = solve_ivp(lambda t, y: np.array(-0.5 * y[0]), (0.0, 1.0), [1.0], t_eval=[1.0])
print(r.nfev, all(seen), len(seen) == r.nfev, struct.pack("<d", r.y[0, -1]).hex())
`);
  assert.equal(out, "0\n[None, None, None, None, None, None]\n" + out.split("\n")[2] + "\n");
  const [nfev, all, same] = out.split("\n")[2].split(" ");
  assert.ok(Number(nfev) > 0);
  assert.equal(all, "True");
  assert.equal(same, "True");
});
