# scipy.integrate.quad where its loop is the kernel's (engine/algo-quadrature-adaptive-gk), against SciPy 1.18.1, whose
# output is quadrature_adaptive_gk.expected, but for the lines "repaired" and "limit 1": SciPy says "wrong" and "[]"
# there (QUADPACK's running sums; SPEC.md, differences 1, 2, 4 and 5).  Integrands of + - * / sqrt and abs only.
import math
import sys
import warnings
import zlib

import numpy as np
from scipy import integrate
from scipy.integrate import quad

inf = math.inf
warnings.simplefilter("ignore")
try:
    from _packs import quadrature_adaptive_gk as side
    run, asked = side.run, [0]

    def counted(*a):
        asked[0] += 1
        return run(*a)
    side.run = counted
except ImportError:  # (SciPy: the numbers that Sagebrush has)
    side = None


def kernel(calls):
    """whether the kernel was asked that many times since the last question"""
    if side is None:
        return True
    n, asked[0] = asked[0], 0
    return n == calls


# (runs of 2000 subintervals go to the kernel; here those of 25, to save time.  SciPy doesn't know the name)
long = integrate._LONG if side else 2000
integrate._LONG = 25


def noise(x):
    return (x * 12345.678) % 1


print("long runs", long)
# 1. every field, in every bit; the function is called neval times, in SciPy's order
rows = [("singular", lambda x: 1 / math.sqrt(x), 0, 1, {}),
        ("half line", lambda x: 1 / (1 + x * x) / math.sqrt(x), 0, inf, {}),
        ("from -inf", lambda x: 1 / (1 + x * x), -inf, 0.3, dict(epsabs=0, epsrel=1e-12)),
        ("line", lambda x: math.sqrt(abs(x - 1)) / (1 + x**4), -inf, inf, dict(limit=20)),
        ("points", lambda x: 1 / math.sqrt(abs(x - 0.3)) if x != 0.3 else 0.0, 1, 0, dict(points=[0.3, 0.7, 0.3, 0, 5])),
        ("limit", noise, 0, 1, dict(limit=20)),
        ("divergent", lambda x: 1 / x, 0, 1, dict(limit=24)),
        ("long run", noise, 0, 1, dict(limit=60, epsabs=0, epsrel=1e-12)),
        ("long, line", lambda x: noise(abs(x)) / (1 + x * x), -inf, inf, dict(limit=60, epsabs=0, epsrel=1e-12)),
        ("long, points", noise, 0, 1, dict(limit=60, points=[0.25, 0.5], epsabs=0, epsrel=1e-12))]
for name, f, a, b, kw in rows:
    places = []
    r = quad(lambda x: (places.append(x), f(x))[1], a, b, full_output=1, **kw)
    info, n = r[2], r[2]["last"]
    lists = [info[k][:n].tolist() for k in ("alist", "blist", "rlist", "elist")] + [info["level"].tolist()[:n] if "level" in info else 0]
    print(name, r[0].hex(), r[1].hex(), info["neval"] == len(places), n, [type(x).__name__ for x in r], r[3:] and r[3][:30],
          zlib.crc32(repr((lists, places)).encode()), info["iord"][:3].tolist(), info["alist"].shape,
          kernel(name.startswith("long")))
integrate._LONG = long


# 2. what the kernel repairs: known integrals
def repaired(name, f, a, b, value, calls=1, **kw):
    q, e = quad(f, a, b, **kw)
    print("repaired", name, "right" if abs(q - value) <= max(e, 1e-14 * abs(value)) and 0 <= e < inf else "wrong", kernel(calls))


repaired("singularity beside a node", lambda x: 1 / math.sqrt(math.sqrt(abs(x - 0.5 + 2**-54)))**3, 0, 1, 8 * 0.5**0.25)
repaired("one value of 1e15", lambda x: 1e15 if x == 0.5 else 1 / math.sqrt(x), 0, 1, 2)
repaired("one value of 1e30, half line", lambda x: 1e30 if x == 1 else 1 / (1 + x) / math.sqrt(x), 0, inf, math.pi)
repaired("overflow of b - a", lambda x: 1e-308, -1.7e308, 1.7e308, 3.4)
# (right in SciPy too, whose sum of the errors is only just within the tolerance, and not when it is made again)
repaired("sum of the errors", lambda x: 1e-4 / (1e-8 + x * x) + 1 / (1 + x * x), 0, inf, math.pi, limit=200,
         epsabs=0, epsrel=2e-14)
print("repaired sign of the error", quad(lambda x: max(0.0, x + 0.5), 0.5, inf, epsabs=0, epsrel=1e-10)[1] >= 0, kernel(1))
print("limit 1", [len(s) > 0 for s in quad(lambda x: 1 / math.sqrt(x), 0, 1, points=[], limit=1, full_output=1)[3:]], kernel(0))

integrate._LONG = 25
# 3. a function's own exceptions come out of a kernel's run, and quad within quad works
for e in (MemoryError("mine"), RuntimeError("mine"), ImportError("mine")):
    calls = [0]

    def late(x):
        calls[0] += 1
        if calls[0] == 1200:
            raise e
        return noise(x)
    try:
        quad(late, 0, 1, limit=60, epsabs=0, epsrel=1e-12)
    except Exception as got:
        print(got is e, calls, kernel(1))
integrate._LONG = long
spike = lambda y: 1e15 if y == 0.5 else 1 / math.sqrt(y)
print("repaired nested", abs(quad(lambda x: quad(spike, 0, 1)[0] * spike(x), 0, 1)[0] - 4) < 1e-6)

# 4. arguments
nan = math.nan
for kw in (dict(limit=2.5), dict(limit=None), dict(limit=0), dict(epsabs=0, epsrel=0), dict(points=range(60)), dict(a="0"), dict(func=3)):
    try:
        print(quad(**{**dict(func=lambda x: x, a=0, b=1), **kw}))
    except Exception as e:
        print(type(e).__name__, e)
one = quad(lambda x: 1 / math.sqrt(x), 0, 1)
fixed = np.array([0.25, 9, 0.5, 9])[::2]
fixed.flags.writeable = False
print(one == quad(lambda x: np.float64(1 / math.sqrt(x)), np.float32(0), np.array(1)), quad(noise, 1, nan)[0],
      quad(noise, 0, 1, points=fixed) == quad(noise, 0, 1, points=(0.5, 0.25)))

# 5. without the packs' files QUADPACK's loop goes on, as SciPy's does
kept, sys.modules["_packs"] = sys.modules.get("_packs"), None
print("without the kernel", quad(lambda x: 1e15 if x == 0.5 else 1 / math.sqrt(x), 0, 1),
      quad(noise, 0, 1, limit=60, epsabs=0, epsrel=1e-12)[0].hex())
sys.modules["_packs"] = kept

# 6. what the kernel says it needs is enough: a call is refused before it starts, or not at all
late = early = done = 0
if side is None:
    pass
else:
    import _algos
    import _skltree
    rng = np.random.default_rng(1)
    for limit, points in ((1, None), (3, 1), (17, None), (65, 40), (257, None), (300, 299), (513, 0), (1025, 9), (1025, None), (17000, None)):
        for bound in (44, 47, 100):
            calls = [0]

            def values(X):
                calls[0] += 1
                return rng.random(21)  # (so that `limit` is reached)
            _skltree._test_bound(bound * 65536)  # (a module starts with 46 pages, 1 MB of them free: only the last shape needs more)
            try:
                got = _algos.call("quadrature", "adaptive-gk",
                                  (None if points is None else np.linspace(0.1, 0.9, points), rng.random(0), rng.random(0)),
                                  (0, 1, 0, 1e-13, limit, 1), (values,))
                done += got[0][4] == limit
            except MemoryError:
                late += calls[0] > 0
                early += calls[0] == 0
            finally:
                _skltree._test_bound(None)
print("refused after the start:", late, side is None or (early, done) == (12, 18))
