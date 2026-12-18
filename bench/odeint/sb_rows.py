import sys, time
sys.path.insert(0, __import__("os").path.dirname(__import__("os").path.abspath(__file__)))
import numpy as np
from scipy.integrate import odeint
from fx import FIX, counted
for name in sys.argv[1:]:
    f, y0, t, args = FIX[name]
    g, c = counted(f)
    t0 = time.process_time(); w0 = time.time()
    try:
        sol, info = odeint(g, y0, t, args=args, full_output=True)
    except Exception as e:
        print("%-8s !! %s: %s (calls %d, cpu %.1fs)" % (name, type(e).__name__, str(e)[:100], c[0], time.process_time() - t0)); continue
    cpu = time.process_time() - t0; wall = time.time() - w0
    ref = np.load(__import__("os").path.join(__import__("os").environ.get("OUT", "."), "ref_%s.npy") % name) if name in ("C28","C10","ROB","VDP1","LZ15","DECAY","VDP1000") else None
    err = float(np.max(np.abs(sol - ref))) if ref is not None else float("nan")
    print("%-8s calls %7d nst %6d cpu %.2fs wall %.2fs %.1f us/call maxerr-vs-ref %.2e" % (name, c[0], info["nst"][-1], cpu, wall, cpu / c[0] * 1e6, err), flush=True)
