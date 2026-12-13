import time
import numpy as np
from scipy.integrate import odeint
calls = [0]
def lorenz(X, t, s, r, b):
    calls[0] += 1
    x, y, z = X
    return [s * (y - x), x * (r - y) - x * z, x * y - b * z]
t = np.linspace(0, 200, 20001)
t0 = time.process_time(); w0 = time.perf_counter()
sol = odeint(lorenz, [1.0, 1.0, 1.0], t, args=(10.0, 28.0, 8 / 3))
dt = time.process_time() - t0; wt = time.perf_counter() - w0
print("CPU %.3f s wall %.3f s, rhs calls %d, %.1f us/call CPU, %.1f us/call wall" % (dt, wt, calls[0], dt / calls[0] * 1e6, wt / calls[0] * 1e6), sol[-1].round(6).tolist())
