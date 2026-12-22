import sys, time, warnings
sys.path.insert(0, __import__("os").path.dirname(__import__("os").path.abspath(__file__)))
import numpy as np
from scipy.integrate import odeint, solve_ivp
from fx import FIX

TOL = 1.49012e-8


def wnorm(y, ref, rtol=TOL, atol=TOL):
    return float(np.max(np.abs(y - ref) / (rtol * np.abs(ref) + atol)))


names = sys.argv[1:] or ["C28", "C10", "ROB", "VDP1000", "VDP1", "LZ15", "DECAY"]
for name in names:
    f, y0, t, args = FIX[name]
    t0 = time.process_time()
    r13 = odeint(f, y0, t, args=args, rtol=1e-13, atol=1e-13, mxstep=10 ** 7)
    r12 = odeint(f, y0, t, args=args, rtol=1e-12, atol=1e-12, mxstep=10 ** 7)
    rad = solve_ivp(lambda tt, y, *a: f(y, tt, *a), (t[0], t[-1]), y0, method="Radau", rtol=1e-13, atol=1e-13,
                    t_eval=t, args=args or None)
    R = rad.y.T
    dflt, info = odeint(f, y0, t, args=args, full_output=True)
    # error of default SciPy against the reference (odeint 1e-13), absolute and weighted
    err = np.abs(dflt - r13)
    i, j = np.unravel_index(np.argmax(err), err.shape)
    print("%-8s ref check: |odeint13-Radau13| max %.2e  |odeint13-odeint12| max %.2e  (Radau status %d)" % (
        name, np.max(np.abs(r13 - R)), np.max(np.abs(r13 - r12)), rad.status))
    print("%-8s default SciPy: max abs err %.2e at t=%.6g comp %d (ref %.8g); weighted-max err %.3g; max |y| %.3g; cpu %.1f" % (
        name, err[i, j], t[i], j, r13[i, j], wnorm(dflt, r13), np.max(np.abs(r13)), time.process_time() - t0))
    np.save(__import__("os").path.join(__import__("os").environ.get("OUT", "."), "ref_%s.npy") % name, r13)
    np.save(__import__("os").path.join(__import__("os").environ.get("OUT", "."), "dflt_%s.npy") % name, dflt)
    if name == "LZ15":
        for T in (5, 10, 12, 14.08, 15):
            k = t <= T + 1e-12
            print("   LZ15 window t<=%-5g default err max %.3e weighted %.3g" % (T, np.max(np.abs(dflt[k] - r13[k])), wnorm(dflt[k], r13[k])))
        k = np.argmin(np.abs(t - 14.08))
        print("   z(14.08) ref %.7f radau %.7f default %.7f ; z(15) ref %.7f default %.7f" % (r13[k, 2], R[k, 2], dflt[k, 2], r13[-1, 2], dflt[-1, 2]))
