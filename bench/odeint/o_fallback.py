import sys, time, warnings
sys.path.insert(0, __import__("os").path.dirname(__import__("os").path.abspath(__file__)))
import numpy as np
from scipy.integrate import odeint, ode, solve_ivp
from fx import FIX, counted

TOL = 1.49012e-8
names = [a for a in sys.argv[1:] if not a.startswith("-")] or ["C28", "C10", "ROB", "VDP1", "VDP1000"]
skip_vode = "-novode" in sys.argv
only_vode = "-onlyvode" in sys.argv
for name in names:
    f, y0, t, args = FIX[name]
    if not only_vode:
        # LSODA: work in Adams stretch vs BDF stretch (at output resolution)
        sol, info = odeint(f, y0, t, args=args, full_output=True)
        m = info["mused"]
        first_b = next((i for i in range(len(m)) if m[i] == 2), None)
        if first_b is not None:
            nfe_before = int(info["nfe"][first_b - 1]) if first_b > 0 else 0
            print("%-8s LSODA nfe %d; up to last Adams output t=%.4g: nfe %d nst %d nje %d; BDF stretch nfe %d" % (
                name, info["nfe"][-1], t[first_b], nfe_before, info["nst"][first_b - 1] if first_b else 0,
                info["nje"][first_b - 1] if first_b else 0, info["nfe"][-1] - nfe_before))
        # solve_ivp BDF (a second black-box BDF-only, variable-order solver)
        for meth in (["BDF"] if "-bdfonly" in sys.argv else ["BDF", "Radau"]):
            g, c = counted(lambda tt, y, *a: f(y, tt, *a))
            t0 = time.process_time()
            r = solve_ivp(g, (t[0], t[-1]), y0, method=meth, rtol=TOL, atol=TOL, args=args or None, t_eval=t)
            print("%-8s solve_ivp %-5s calls %8d nfev %8d njev %5d nlu %5d status %d cpu %.2f" % (
                name, meth, c[0], r.nfev, r.njev, r.nlu, r.status, time.process_time() - t0))
    if skip_vode:
        continue
    for method, jac, grid in (("bdf", True, "grid"), ("bdf", True, "end"), ("bdf", False, "grid"), ("adams", False, "grid")):
        g, c = counted(lambda tt, y, *a: f(y, tt, *a))
        r = ode(g).set_integrator("vode", method=method, with_jacobian=jac, rtol=TOL, atol=TOL, nsteps=10 ** 9)
        r.set_initial_value(y0, t[0]).set_f_params(*args)
        t0 = time.process_time()
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            for tt in (t[1:] if grid == "grid" else t[-1:]):
                r.integrate(tt)
                if not r.successful():
                    break
        print("%-8s VODE %-5s newton=%-5s %-4s calls %10d ok %s cpu %.1f" % (name, method, jac, grid, c[0], r.successful(),
              time.process_time() - t0))
        sys.stdout.flush()
