# F18: standard Lorenz in state order (z, x, y), tight tolerances, 4 solves over r.
import sys, time
import numpy as np
from scipy.integrate import odeint
s, b = 10.0, 8 / 3
calls = [0]
def f(Y, t, r):
    calls[0] += 1
    z, x, y = Y
    return [x * y - b * z, s * (y - x), r * x - y - z * x]
t = np.linspace(0, 1000, 100001)
W = time.perf_counter(); tot = 0
for r in (10, 23, 24, 25):
    calls[0] = 0
    w0 = time.perf_counter()
    sol, info = odeint(f, [0.01, 0.1, -6.0], t, args=(r,), rtol=1e-9, atol=1e-11, mxstep=5000, full_output=True)
    w = time.perf_counter() - w0
    m = info.get("mused", np.zeros(1, int))
    runs = [int(m[0])] + [int(q) for p, q in zip(m[:-1], m[1:]) if p != q]
    tot += calls[0]
    print("F18 r=%d calls %d nst %d nje %d mused-runs %s wall %.2f s end %s" % (r, calls[0], info["nst"][-1], info["nje"][-1] if "nje" in info else -1,
          runs[:6], w, np.round(sol[-1], 6).tolist()), flush=True)
    if "-ref" in sys.argv:
        ref = odeint(f, [0.01, 0.1, -6.0], t, args=(r,), rtol=1e-13, atol=1e-15, mxstep=10**7)
        e = np.abs(sol - ref).max(axis=1)
        bad = np.nonzero(e > 1e-4)[0]
        print("    vs 1e-13 ref: max err %.2e; first t with err>1e-4: %s; max err for t<=20: %.2e" % (e.max(), t[bad[0]] if len(bad) else None, e[t <= 20].max()))
print("F18 total calls %d wall %.2f s" % (tot, time.perf_counter() - W))
