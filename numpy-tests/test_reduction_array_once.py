import warnings

import numpy as np

# Each reduction converts an array-like once, as NumPy does: an object whose __array__ counts its calls and gives
# another shape from the second call on is read once, and that one array is both what out= is checked against and
# what is reduced (ptp, which reduces it for the maximum and again for the minimum, reads it twice, as NumPy's does)
warnings.filterwarnings("ignore")


class Shifty:
    def __init__(self, data):
        self.calls = 0
        self.data = data

    def __array__(self, dtype=None, copy=None):
        self.calls += 1
        r = np.array(self.data if self.calls == 1 else [[0.0], [0.0]])
        return r if dtype is None else r.astype(dtype)


data = [[1.0, 2.0, 3.0], [4.0, 5.0, 6.0]]
names = ["sum", "prod", "max", "min", "amax", "amin", "all", "any", "var", "std", "mean", "nansum", "nanprod",
         "nanmax", "nanmin", "nanmean", "nanvar", "nanstd", "ptp", "median"]
for name in names:
    f = getattr(np, name)
    kws = [{}, {"out": np.zeros(3)}, {"out": np.zeros(3, np.float32)}, {"out": np.zeros((1, 3)), "keepdims": True},
           {"out": np.zeros(1)}, {"keepdims": True}]
    if name not in ("ptp", "median", "all", "any"):  # (all and any take where= but ignore it: a known gap)
        w = {"where": [[True, True, True], [True, False, True]]}
        if name in ("max", "min", "amax", "amin", "nanmax", "nanmin"):
            w["initial"] = -1.0 if "max" in name else 99.0
        kws += [w, dict(w, out=np.zeros(3))]
    for kw in kws:
        s = Shifty(data)
        tag = "%s %s" % (name, ", ".join("%s=%s" % (k, np.shape(v) if k == "out" else v) for k, v in sorted(kw.items())))
        try:
            r = f(s, axis=0, **kw)
            print(tag, "calls", s.calls, np.asarray(r).shape, np.asarray(r).tolist(),
                  "is out" if r is kw.get("out", 0) else "")
        except (ValueError, TypeError) as e:
            print(tag, "calls", s.calls, type(e).__name__, str(e))

for kw in ({}, {"out": np.zeros(())}, {"out": np.zeros(1)}, {"dtype": np.float32}):
    s = Shifty([[1.0, 2.0], [3.0, 4.0]])
    try:
        r = np.trace(s, **kw)
        print("trace", sorted(kw), "calls", s.calls, np.asarray(r).tolist())
    except (ValueError, TypeError) as e:
        print("trace", sorted(kw), "calls", s.calls, type(e).__name__, str(e))
