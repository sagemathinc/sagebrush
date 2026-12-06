import sys
sys.path.insert(0, __import__("os").path.dirname(__import__("os").path.abspath(__file__)))
import numpy as np
from scipy.integrate import odeint
from fx import counted, ROB_T, vdp


def rob_bb(Y, t):
    a, b, c = Y
    return [-0.04 * a + 1e4 * b * c, 0.04 * a - 1e4 * b * c - 3e7 * b * b, 3e7 * b * b]


def rob_pow(Y, t):
    a, b, c = Y
    return [-0.04 * a + 1e4 * b * c, 0.04 * a - 1e4 * b * c - 3e7 * b ** 2, 3e7 * b ** 2]


def rob_arr(Y, t):
    a, b, c = Y
    return np.array([-0.04 * a + 1.0e4 * b * c, 0.04 * a - 1.0e4 * b * c - 3.0e7 * b * b, 3.0e7 * b * b])


def rob_split(Y, t):
    a, b, c = Y
    r1, r2, r3 = 0.04 * a, 1e4 * b * c, 3e7 * b * b
    return [-r1 + r2, r1 - r2 - r3, r3]


grids = {"0+logspace(-6,5,200)": ROB_T, "linspace(0,1e5,201)": np.linspace(0, 1e5, 201),
         "[0,1e5]": np.array([0.0, 1e5]), "0+logspace(-5,5,200)": np.concatenate([[0.0], np.logspace(-5, 5, 200)])}
for gname, t in grids.items():
    for f in (rob_bb, rob_pow, rob_arr, rob_split):
        g, c = counted(f)
        sol, info = odeint(g, [1.0, 0.0, 0.0], t, full_output=True)
        m = info["mused"]
        runs = [int(m[0])] + [int(b) for a, b in zip(m[:-1], m[1:]) if a != b]
        print("ROB %-22s %-9s nfe %5d nst %4d nje %3d runs %s y_end %s" % (gname, f.__name__, info["nfe"][-1], info["nst"][-1],
              info["nje"][-1], runs, np.array2string(sol[-1], precision=10)))

for npts in (301, 1001, 3001, 300001):
    g, c = counted(vdp)
    sol, info = odeint(g, [2.0, 0.0], np.linspace(0, 3000, npts), args=(1000.0,), full_output=True)
    m = info["mused"]
    idx = [0] + [i for i in range(1, len(m)) if m[i] != m[i - 1]]
    print("VDP1000 pts %6d nfe %5d nst %5d nje %3d msg %r switch-points %s" % (npts, info["nfe"][-1], info["nst"][-1], info["nje"][-1],
          info["message"], [(round(float(info["tcur"][i]), 3), int(m[i])) for i in idx][:20]))
