import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// odeint's LSODA edge cases from #5052. Unless a comment says otherwise, the expected values are what CPython 3.14's
// SciPy 1.18.1 gives for the same calls.
const run = (program: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", program], { encoding: "utf8" });

test("odeint: mxstep bounds the steps to an output time across its critical times, as SciPy's one call per output time does", () => {
  const out = run(`
from scipy.integrate import odeint
import warnings
f = lambda y, t: [1.]
def go(t, tcrit, mxstep):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        y, i = odeint(f, [0.], t, tcrit=tcrit, h0=.5, hmax=.5, mxstep=mxstep, full_output=True)
    print(y[:, 0].tolist(), i["message"], i["nst"].tolist(), i["tcur"].tolist(), [x.category.__name__ for x in w])
go([0., 1.], [.5, 1.], 1)
go([0., 1.], [.5], 1)
go([0., 1.], [.5, 1.], 2)
go([0., .5, 1.], [.5, 1.], 1)`);
  assert.deepEqual(out.trim().split("\n"), [
    "[0.0, 0.5] Excess work done on this call (perhaps wrong Dfun type). [1] [0.5] ['ODEintWarning']",
    "[0.0, 0.5] Excess work done on this call (perhaps wrong Dfun type). [1] [0.5] ['ODEintWarning']",
    "[0.0, 0.9999999999999996] Integration successful. [2] [0.9999999999999996] []",
    "[0.0, 0.5, 0.9999999999999996] Integration successful. [1, 2] [0.5, 0.9999999999999996] []",
  ]);
});

test("odeint: a critical time within LSODA's roundoff of the initial time is the initial time, not illegal input", () => {
  const out = run(`
from scipy.integrate import odeint
import math, warnings
f = lambda y, t: [1.]
with warnings.catch_warnings():
    warnings.simplefilter("error")
    print(odeint(f, [1.], [1., 2.], tcrit=[math.nextafter(1., 2.)])[:, 0].tolist())
    print(odeint(f, [1.], [1., 2.], tcrit=[1. + 4.4e-16])[:, 0].tolist())
    print(odeint(f, [1.], [1., 2.], tcrit=[math.nextafter(1., 2.)], h0=1e-3)[:, 0].tolist())
    # A decreasing grid (SciPy's wrapper refuses its critical time; Sagebrush keeps it)
    print(odeint(f, [1.], [2., 1.], tcrit=[math.nextafter(2., 1.)])[:, 0].tolist())`);
  assert.deepEqual(out.trim().split("\n"), ["[1.0, 2.0]", "[1.0, 2.0]", "[1.0, 2.0]", "[1.0, 0.0]"]);
});

test("odeint: on a span of 1e-170 a step limited by hmax keeps stepping until it reaches the output time", () => {
  // The direction tests' products underflowed to zero and reported tout reached after one step of 1e-171. SciPy's
  // own LSODA claims success there with NaN; Sagebrush reaches tout, where exp(1e-170) is 1.0.
  const out = run(`
from scipy.integrate import odeint
for t in ([0., 1e-170], [0., 1e-170, 2e-170], [0., -1e-170]):
    y, i = odeint(lambda y, t: [y[0]], [1.], t, hmax=1e-171, full_output=True)
    print(y[:, 0].tolist(), i["message"], [abs(c) >= abs(s) for c, s in zip(i["tcur"].tolist(), t[1:])])`);
  assert.deepEqual(out.trim().split("\n"), [
    "[1.0, 1.0] Integration successful. [True]",
    "[1.0, 1.0, 1.0] Integration successful. [True, True]",
    "[1.0, 1.0] Integration successful. [True]",
  ]);
});

test("odeint: a critical output time equal to tout is reached as SciPy's and master's at every scale; without tcrit a tiny span steps to tout", () => {
  // f = 1/h with h = hmax = h0 and t = [a, a + k*h]. With tcrit = [a + k*h] the expected rows are SciPy 1.18.1's (and
  // master's): at a = 1 and 2**40 tcrit lies within LSODA's 100*eps*(|tn| + |h|) of tn after one step, which returns
  // the state at tn (1.0); at a = 2**-515 itask 4's (tn - tout)*h underflows and takes tout as reached, intdy giving
  // the exact k.0 after one step. Without tcrit (itask 1, #5052) every scale steps to tout (k steps, k.0), where
  // SciPy gives k.0 after one step at 2**-515.
  const out = run(`
from scipy.integrate import odeint
for a, h in ((2.0**-515, 2.0**-567), (1.0, 2.0**-52), (2.0**40, 2.0**-12)):
    for k in (8, 3):
        for tc in ([a + k*h], None):
            y, i = odeint(lambda y, t: [1/h], [0.], [a, a + k*h], h0=h, hmax=h, tcrit=tc, full_output=True)
            print(y[:, 0].tolist(), i["message"], i["nst"].tolist(), (i["tcur"][0] - a)/h)`);
  const steps = ["[0.0, 8.0] Integration successful. [8] 8.0", "[0.0, 3.0] Integration successful. [3] 3.0"];
  const scale = ["[0.0, 1.0] Integration successful. [1] 1.0", steps[0], "[0.0, 1.0] Integration successful. [1] 1.0", steps[1]];
  assert.deepEqual(out.trim().split("\n"), [
    "[0.0, 8.0] Integration successful. [1] 1.0", steps[0], "[0.0, 3.0] Integration successful. [1] 1.0", steps[1],
    ...scale, ...scale,
  ]);
});

test("odeint: a subnormal hmax on a constant solution is still NaN with success, as SciPy's", () => {
  const out = run(`
from scipy.integrate import odeint
y, i = odeint(lambda y, t: [0.], [1.], [0., 1e-308], hmax=1e-309, full_output=True)
print(y[:, 0].tolist(), i["message"], i["nst"].tolist())`);
  assert.equal(out.trim(), "[1.0, nan] Integration successful. [1]");
});

test("odeint: integer options convert as SciPy's C long, and the solver's keep their low 32 bits", () => {
  const out = run(`
from scipy.integrate import odeint
import warnings
warnings.simplefilter("ignore")
f = lambda y, t: [1.]
for name in ("mxstep", "mxhnil", "ixpr", "mxordn", "mxords", "col_deriv", "full_output"):
    for v in (2**80, -2**63 - 1):
        try:
            odeint(f, [0.], [0., 1.], **{name: v})
            print(name, "accepted")
        except OverflowError as e:
            print(name, e)
for v in (2**31, 2**40, -2**31 - 1, 2**63 - 1):
    print(v, odeint(f, [0.], [0., 1.], mxstep=v)[:, 0].tolist())
try:
    odeint(f, [0.], [0., 1.], mxordn=2**31)
except Exception as e:
    print(type(e).__name__, e)`);
  const lines = out.trim().split("\n");
  const names = ["mxstep", "mxhnil", "ixpr", "mxordn", "mxords", "col_deriv", "full_output"];
  assert.deepEqual(lines.slice(0, 14), names.flatMap((n) => [n, n].map((m) => `${m} Python int too large to convert to C long`)));
  assert.deepEqual(lines.slice(14), [
    "2147483648 [0.0, 0.0]",
    "1099511627776 [0.0, 1.0]",
    "-2147483649 [0.0, 1.0]",
    "9223372036854775807 [0.0, 0.0]",
    "error Incorrect value for mxordn.",
  ]);
});

test("odeint: a first step of 0 (an infinite derivative) is illegal input whatever tcrit is", () => {
  // Where tcrit is at or after the only output left, SciPy 1.18.1 calls this successful, without a warning, and gives
  // the start's values for the end: [1.0, nan] for slopes [1, inf], though the first component is 1.125 there.
  const out = run(`
from scipy.integrate import odeint
import math, warnings
f = lambda y, t: [1., math.inf]
for t, tcrit in (([0., .125], [1.]), ([0., .125], [.125]), ([0., .125], [.0625, 1.]), ([.125, 0.], [0.]), ([0., .125], [.0625])):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        y, i = odeint(f, [1., 2.], t, tcrit=tcrit, full_output=True)
    print(i["message"], [x.category.__name__ for x in w])`);
  assert.deepEqual(out.trim().split("\n"), Array(5).fill("Illegal input detected (internal error). ['ODEintWarning']"));
});
