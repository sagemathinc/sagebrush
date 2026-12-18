# A delay-equation driver like the course's: many short odeint solves, the RHS
# querying an interpolated history that grows after every solve.
# Mackey-Glass y'(t) = b*y(t-tau)/(1+y(t-tau)^p) - g*y(t), tau=17, constant history 1.2.
import time
import numpy as np
from scipy.integrate import odeint

B, G, P, TAU = 0.2, 0.1, 10.0, 17.0
hist_t = [-TAU - 1.0, 0.0]
hist_y = [1.2, 1.2]
calls = [0]


def past(s):
    return float(np.interp(s, hist_t, hist_y))


def rhs(y, t):
    calls[0] += 1
    yd = past(t - TAU)
    return [B * yd / (1.0 + yd ** P) - G * y[0]]


for dt, T in ((1.0, 300.0), (0.1, 300.0)):
    hist_t[:] = [-TAU - 1.0, 0.0]
    hist_y[:] = [1.2, 1.2]
    calls[0] = 0
    per = []
    nsts = []
    t0 = time.process_time()
    y = [1.2]
    grid = np.arange(0.0, T + dt / 2, dt)
    for a, b in zip(grid[:-1], grid[1:]):
        c0 = calls[0]
        sol, info = odeint(rhs, y, [a, b], full_output=True)
        y = [float(sol[-1, 0])]
        hist_t.append(float(b))
        hist_y.append(y[0])
        per.append(calls[0] - c0)
        nsts.append(int(info["nst"][-1]))
    cpu = time.process_time() - t0
    per = np.array(per)
    print("dde dt=%g T=%g solves %d calls %d per-solve calls mean %.1f median %d min %d max %d nst mean %.1f y(T) %.8f cpu %.3fs (%.1f us/call)" % (
        dt, T, len(per), calls[0], per.mean(), int(np.median(per)), per.min(), per.max(), np.mean(nsts), y[0], cpu,
        cpu / calls[0] * 1e6))
