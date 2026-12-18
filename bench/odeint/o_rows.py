import sys, warnings, time
sys.path.insert(0, __import__("os").path.dirname(__import__("os").path.abspath(__file__)))
import numpy as np
from scipy.integrate import odeint
from fx import FIX, counted

names = sys.argv[1:] or list(FIX)
for name in names:
    f, y0, t, args = FIX[name]
    g, c = counted(f)
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        t0 = time.process_time()
        sol, info = odeint(g, y0, t, args=args, full_output=True)
        cpu = time.process_time() - t0
    m = info["mused"]
    runs = [int(m[0])] + [int(b) for a, b in zip(m[:-1], m[1:]) if a != b]
    tsw = sorted(set(float(x) for x in info["tsw"]))
    print("%-9s calls %8d nfe %8d nst %7d nje %4d n*nje %5d maxnqu %2d mused-runs %s ntsw %d tsw0 %s msg %r warns %d cpu %.3f" % (
        name, c[0], info["nfe"][-1], info["nst"][-1], info["nje"][-1], len(y0) * info["nje"][-1], int(info["nqu"].max()),
        runs, len(tsw), ["%.4g" % x for x in tsw[:5]], info["message"], len(w), cpu))
