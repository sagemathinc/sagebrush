import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Each row gives the issue, the SciPy 1.18.1 / NumPy 2.5.1 observation,
// and the required Sagebrush result. Run each in a fresh interpreter.
// scipy.special — intentional: fixed upstream bug #26340 (cancelled
// maxima), #27140 (empty sign), #27139 (unsigned shift), #27145 (negative N).
const imports = `
import math, sys, warnings
sys.tracebacklimit = 0
from io import BytesIO
import numpy as np
import numpy.linalg as n
import scipy.special as s
import scipy.integrate as i
import scipy.io as j
`;

function row(issue: string, pin: string, expected: string, code: string) {
  test(issue, () => {
    const output = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", imports + code], { encoding: "utf8" });
    assert.equal(output.trim(), expected, issue + " (reference: " + pin + ")");
  });
}

row("scipy#26340", "nan nan", "999.0 1.0", `
v, sign = s.logsumexp([1000.,1000.,999.], b=[1.,-1.,1.], return_sign=True)
print(float(v), float(sign))
for weights in ([1.,-1.,1.], [-1.,1.,1.]):
    assert s.logsumexp([2.,2.,1.], b=weights, return_sign=True) == (1.,1.)
a = [[1000.,1000.,-900.], [1000.,1000.,-np.inf], [5.,4.,3.]]
v, sign = s.logsumexp(a, b=[-1.,1.,-1.], axis=1, return_sign=True)
assert v[0] == -900 and v[1] == -np.inf and sign.tolist() == [-1.,0.,-1.]
assert s.logsumexp(a[0], b=[1.,-1.,1.]) == -900
assert s.logsumexp([2000,2000,1000,1000,-900], b=[1,-1,1,-1,1]) == -900
`);

row("scipy#27140", "[-inf, -inf] [-1.0, -1.0]", "[-inf, -inf] [0.0, 0.0]", `
v, sign = s.logsumexp(np.empty((2,0)), axis=1, return_sign=True)
print(v.tolist(), sign.tolist())
v, sign = s.logsumexp(np.empty((2,0,3)), axis=(1,2), return_sign=True, keepdims=True)
assert v.shape == sign.shape == (2,1,1) and np.all(v == -np.inf) and np.all(sign == 0)
`);

row("scipy#27139", "[nan, 0.0]", "[0.26894142, 0.73105858]", `
p = s.softmax(np.array([0,1], dtype=np.uint64))
print([round(float(x), 8) for x in p])
for dt in (np.uint8, np.uint16, np.uint32, np.uint64):
    x = np.array([[0,1],[4,3]], dtype=dt)
    y = s.softmax(x, axis=-1)
    assert np.allclose(y, s.softmax(x.astype(float), axis=-1)) and np.allclose(y.sum(axis=1), 1.)
`);

row("scipy#27145", "nan", "0.0", `
print(float(s.comb(-1,0,repetition=True)))
assert s.comb(-1,0,repetition=True,exact=True) == 0
assert s.comb(0,0,repetition=True) == 1
assert s.comb([[-1],[2]], [0,1,2], repetition=True).tolist() == [[0,0,0],[1,2,3]]
`);

row("scipy#24770", "nan+nanj", "True", `
print(abs(s.lambertw(-1/math.e) + 1) < 1e-7)
`);

row("scipy#26556", "0 0 0", "True", `
values = (s.exp2(-1074.), s.exp10(-310.), s.erfc(27.))
print(all(x > 0 and abs(x-y) <= 5e-324 for x,y in zip(values, (5e-324, 1e-310, 5.23705e-319))))
`);

row("scipy#26423", "nan", "True", `
print(math.isclose(s.betaln(1e100,1e107), -1.711809570095832e101, rel_tol=1e-14))
`);

row("scipy#3559", "-0.02525026844681163", "True", `
print(math.isclose(s.eval_legendre(998,0.), -0.02525026844680761, rel_tol=1e-14))
`);

row("scipy#26535", "1.053583186093897e-246", "True", `
print(math.isclose(s.gammainc(4539.614661308867,2638.6378101262785), 1.0535831861145413e-246, rel_tol=1e-12))
`);
