import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// odeint's h0 against SciPy itself: the expected values are what CPython 3.14.10's SciPy 1.18.0 (LSODA) gives for
// the same calls; Sagebrush's odeint (Dormand-Prince) agrees within the tolerances.
const run = (program: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", program], { encoding: "utf8" });

test("odeint: h0 is signed, as SciPy's; one with the direction of integration is its first step, one against it an error", () => {
  const out = run(`
from scipy.integrate import odeint
import json
f = lambda y, t: -y
print(json.dumps(odeint(f, 1., [1., 0.], h0=-0.1)[:, 0].tolist()))
print(json.dumps(odeint(f, [1., 2.], [1., .5, 0.], h0=-0.05).tolist()))
print(json.dumps(odeint(f, 1., [0., 1.], h0=0.1)[:, 0].tolist()))
try:
    odeint(f, 1., [0., 1.], h0=-0.1)
except ValueError as e:
    print("ValueError", "against the direction" in str(e))`);
  const lines = out.trim().split("\n");
  const close = (got: any, want: any) => {
    if (Array.isArray(want)) { assert.equal(got.length, want.length); want.forEach((w: any, i: number) => close(got[i], w)); return; }
    assert.ok(Math.abs(got - want) <= 1e-6 * Math.max(1, Math.abs(want)), `${got} vs ${want}`);
  };
  close(JSON.parse(lines[0]), [1.0, 2.7182820364323015]);
  close(JSON.parse(lines[1]), [[1.0, 2.0], [1.6487213422503033, 3.2974426845006066], [2.7182819842446824, 5.436563968489365]]);
  close(JSON.parse(lines[2]), [1.0, 0.3678794626703617]);
  // (SciPy 1.18.0 gives LSODA's illegal-input warning and undefined rows there; Sagebrush refuses it)
  assert.equal(lines[3], "ValueError True");
});
