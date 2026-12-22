import math
import numpy as np
from scipy.integrate import odeint
for name, a in (("ST (stiffness on: a=10**t)", lambda t: 10.0 ** t), ("STOFF (stiffness off: a=10**(6-t))", lambda t: 10.0 ** (6 - t)),
                ("STBUMP (a=1e6 on [2,4], else 1)", lambda t: 1.0 + 1e6 * math.exp(-((t - 3.0) / 0.5) ** 8))):
    t = np.linspace(0, 6, 60001)
    c = [0]
    def f(y, tt):
        c[0] += 1
        return [-a(tt) * (y[0] - math.cos(tt)) - math.sin(tt)]
    sol, info = odeint(f, [1.0], t, full_output=True)
    m = info["mused"]
    idx = [i for i in range(1, len(m)) if m[i] != m[i - 1]]
    print("%-36s nfe %5d nst %4d nje %3d maxerr %.2e mused first %d transitions %s msg %r" % (
        name, info["nfe"][-1], info["nst"][-1], info["nje"][-1], np.max(np.abs(sol[:, 0] - np.cos(t))), m[0],
        [(round(float(t[i + 1]), 3), int(m[i - 1]), int(m[i])) for i in idx], info["message"]))
