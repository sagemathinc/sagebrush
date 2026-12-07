import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// odeint's h0 against SciPy itself: the expected values are what CPython 3.14.10's SciPy 1.18.1 (LSODA) gives for
// the same calls; the LSODA port preserves the signed-step and conversion contract.
const run = (program: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", program], { encoding: "utf8" });

test("odeint: h0 is signed, as SciPy's; one with the direction of integration is its first step, one against it an illegal-input warning", () => {
  const out = run(`
from scipy.integrate import odeint
import json, warnings
f = lambda y, t: -y
print(json.dumps(odeint(f, 1., [1., 0.], h0=-0.1)[:, 0].tolist()))
print(json.dumps(odeint(f, [1., 2.], [1., .5, 0.], h0=-0.05).tolist()))
print(json.dumps(odeint(f, 1., [0., 1.], h0=0.1)[:, 0].tolist()))
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    sol,info=odeint(f, 1., [0., 1.], h0=-0.1,full_output=True)
print(w[0].category.__name__,bool(sol[0,0]==sol[1,0]),info["lenrw"],info["leniw"])`);
  const lines = out.trim().split("\n");
  const close = (got: any, want: any) => {
    if (Array.isArray(want)) { assert.equal(got.length, want.length); want.forEach((w: any, i: number) => close(got[i], w)); return; }
    assert.ok(Math.abs(got - want) <= 1e-6 * Math.max(1, Math.abs(want)), `${got} vs ${want}`);
  };
  close(JSON.parse(lines[0]), [1.0, 2.7182820364323015]);
  close(JSON.parse(lines[1]), [[1.0, 2.0], [1.6487213422503033, 3.2974426845006066], [2.7182819842446824, 5.436563968489365]]);
  close(JSON.parse(lines[2]), [1.0, 0.3678794626703617]);
  // (Both engines warn with illegal input, repeating the initial row)
  assert.equal(lines[3], "ODEintWarning True 0 0");
});

test("odeint: h0 is the first step taken (tcur), a Decimal h0 is taken as SciPy takes it, and a tiny h0 against the direction warns before workspace assignment", () => {
  const out = run(`
from scipy.integrate import odeint
from decimal import Decimal
import numpy as np
import warnings
f = lambda y, t: -y
r = odeint(lambda y, t: [0.], 1., [1., .99, 0.], h0=-.125, full_output=True)
print(float(r[1]["tcur"][0]))
print(float(odeint(f, 1., [0., 1.], h0=Decimal("0.1"))[-1, 0]), float(odeint(f, 1., [1., 0.], h0=Decimal("-0.1"))[-1, 0]))
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    sol,info=odeint(lambda y,t: [1.],0.,[0.,1e-20],h0=np.float32(-1e-30),full_output=True)
print(w[0].category.__name__,bool(sol[0,0]==sol[1,0]),info["lenrw"],info["leniw"])
try:
    odeint(f, 1., [0., 1.], h0="0.1")
except TypeError as e:
    print("TypeError", e)
class StepText(str):
    def __float__(self):
        return float(str(self))
print(float(odeint(f, 1., [0., 1.], h0=StepText("0.1"))[-1, 0]))
class StaticStep(str):
    @staticmethod
    def __float__():
        return 0.1
print(float(odeint(f, 1., [0., 1.], h0=StaticStep("step"))[-1, 0]))
class BadStep(str):
    def __float__(self):
        return "0.1"
try:
    odeint(f, 1., [0., 1.], h0=BadStep("step"))
except TypeError as e:
    print("TypeError", e)
class T(str):
    pass
for h in (np.str_("0.1"), T("0.1")):
    try:
        odeint(f, 1., [0., 1.], h0=h)
    except TypeError as e:
        print("TypeError", e)`);
  const lines = out.trim().split("\n");
  // (SciPy 1.18.1: a string h0 is "TypeError: must be real number, not str")
  assert.equal(lines[3], "TypeError must be real number, not str");
  // (SciPy 1.18.1: a str subclass with its own __float__ is a step, final value 0.3678794626703617)
  assert.ok(Math.abs(Number(lines[4]) - 0.3678794626703617) <= 1e-6, lines[4]);
  // (SciPy 1.18.1 names them so)
  // (SciPy 1.18.1: a static __float__ is called as CPython calls it; a non-float result is CPython's TypeError)
  assert.ok(Math.abs(Number(lines[5]) - 0.3678794626703617) <= 1e-6, lines[5]);
  assert.equal(lines[6], "TypeError BadStep.__float__ returned non-float (type str)");
  assert.equal(lines[7], "TypeError must be real number, not numpy.str_");
  assert.equal(lines[8], "TypeError must be real number, not T");
  // (SciPy 1.18.1: the first output time is reached by the step of h0 = -0.125, at 0.875)
  assert.equal(lines[0], "0.875");
  const [a, b] = lines[1].split(" ").map(Number);
  assert.ok(Math.abs(a - 0.3678794626703617) <= 1e-6 && Math.abs(b - 2.7182820364323015) <= 1e-6 * 3, lines[1]);
  // (The sign check precedes workspace assignment, including a tiny float32 h0)
  assert.equal(lines[2], "ODEintWarning True 0 0");
});
