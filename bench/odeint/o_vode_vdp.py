import sys, time
sys.path.insert(0, __import__("os").path.dirname(__import__("os").path.abspath(__file__)))
from fx import FIX, counted
from scipy.integrate import ode
f, y0, t, args = FIX["VDP1000"]
for grid in ("end", "grid"):
    g, c = counted(lambda tt, y, *a: f(y, tt, *a))
    r = ode(g).set_integrator("vode", method="bdf", with_jacobian=True, rtol=1.49012e-8, atol=1.49012e-8, nsteps=10**9)
    r.set_initial_value(y0, t[0]).set_f_params(*args)
    t0 = time.process_time()
    for tt in (t[1:] if grid == "grid" else t[-1:]):
        r.integrate(tt)
    print("VDP1000 VODE bdf newton %s calls %d ok %s y %s cpu %.1f" % (grid, c[0], r.successful(), r.y, time.process_time() - t0), flush=True)
