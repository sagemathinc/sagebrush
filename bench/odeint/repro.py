import sys, time
sys.path.insert(0, __import__("os").path.dirname(__import__("os").path.abspath(__file__)))
import numpy as np
from scipy.integrate import odeint
from fx import course, counted
t = np.linspace(0, 1000, 100001)
W0 = time.perf_counter(); C0 = time.process_time()
for r in [10, 23, 24, 25]:
    g, c = counted(course)
    w0 = time.perf_counter(); c0 = time.process_time()
    sol, info = odeint(g, [1.0, 1.0, 1.0], t, args=(10.0, r, 8 / 3), full_output=True)
    m = info.get("mused", [0])
    runs = [int(m[0])] + [int(b) for a, b in zip(m[:-1], m[1:]) if a != b]
    print("r=%-3d calls %6d nst %5d nje %3d mused-runs %s wall %.3f cpu %.3f y_end %s" % (r, c[0], info["nst"][-1], info["nje"][-1], runs if len(runs) < 8 else "%d changes" % (len(runs) - 1),
          time.perf_counter() - w0, time.process_time() - c0, np.round(sol[-1], 6).tolist()), flush=True)
    if r == 25 and "tsw" in info:
        tc = [float(x) for x in sorted(set(info["tsw"].tolist()))]
        print("   tsw values", tc[:6])
print("loop wall %.3f cpu %.3f" % (time.perf_counter() - W0, time.process_time() - C0))
