# DataFrame reductions over both axes (axis=None) of object values with missing ones, in pandas 3.1.0's nanops
# order: the row-ordered filled copy (sums and pairwise means as pandas adds them), min and max with missing values
# filled by the first other value, skipna=False sums of the missing values themselves, the float conversion's
# OverflowError before the result, and comparison errors kept (Codex review of #16938)
import numpy as np, pandas as pd
D = lambda v: pd.DataFrame({"x": v}, dtype=object)
def show(f):
    try:
        r = f()
        return "%s %r" % (type(r).__name__, r)
    except Exception as e:
        return "!! %s %s" % (type(e).__name__, str(e)[:80])
cases = [
 ("1 sum", lambda: pd.DataFrame({"a":[1e16,1.0], "b":[-1e16,None]}, dtype=object).sum(axis=None)),
 ("1 mean", lambda: pd.DataFrame({"a":[1e16,1.0], "b":[-1e16,None]}, dtype=object).mean(axis=None)),
 ("2 mean", lambda: D([1e16,1.,-1e16,1.,None,0.,0.,0.]).mean(axis=None)),
 ("3 min", lambda: pd.DataFrame({"a":[None,True], "b":[1,1]}, dtype=object).min(axis=None)),
 ("3 max", lambda: pd.DataFrame({"a":[None,True], "b":[1,1]}, dtype=object).max(axis=None)),
 ("3 min0", lambda: pd.DataFrame({"a":[None,-0.0], "b":[0.0,0.0]}, dtype=object).min(axis=None)),
 ("3 max0", lambda: pd.DataFrame({"a":[None,-0.0], "b":[0.0,0.0]}, dtype=object).max(axis=None)),
 ("4 none", lambda: D([None]).sum(axis=None, skipna=False)),
 ("4 f32", lambda: D([np.float32("nan"),1]).sum(axis=None, skipna=False)),
 ("4 complex", lambda: D([complex(float("nan"),2),1]).sum(axis=None, skipna=False)),
 ("4 none 1", lambda: D([1, None]).sum(axis=None, skipna=False)),
 ("4 nan 1", lambda: D([1, np.nan]).sum(axis=None, skipna=False)),
 ("5 sum", lambda: D([10**400,np.nan]).sum(axis=None, skipna=False)),
 ("5 mean", lambda: D([10**400,np.nan]).mean(axis=None, skipna=False)),
 ("5 mean skip", lambda: D([10**400,np.nan]).mean(axis=None)),
 ("6 min", lambda: D([1j,None]).min(axis=None)),
 ("6 max", lambda: D([1j,None]).max(axis=None)),
 ("mix rows sum", lambda: pd.DataFrame({"a":[1e16, 2], "b": pd.Series([1.0, None], dtype=object), "c": [-1e16, 3]}).sum(axis=None)),
 ("mix rows mean", lambda: pd.DataFrame({"a":[1e16, 2], "b": pd.Series([1.0, None], dtype=object), "c": [-1e16, 3]}).mean(axis=None)),
 ("mix min", lambda: pd.DataFrame({"a":[1, 2], "b": pd.Series([None, True], dtype=object)}).min(axis=None)),
 ("allna min", lambda: D([None, None]).min(axis=None)),
 ("allna mean", lambda: D([None, None]).mean(axis=None)),
 ("allna sum", lambda: D([None, None]).sum(axis=None)),
 ("none none sum nf", lambda: D([None, None]).sum(axis=None, skipna=False)),
 ("str none min", lambda: D(["b", None, "a"]).min(axis=None)),
 ("str none sum", lambda: D(["b", None, "a"]).sum(axis=None)),
 ("str none mean", lambda: D(["b", None]).mean(axis=None)),
 ("tie rows max", lambda: pd.DataFrame({"flag":[False, True], "score":[1, None]}).max(axis=None)),
 ("tie rows min", lambda: pd.DataFrame({"flag":[True, False], "score":[0, None]}).min(axis=None)),
 ("tie rows max obj", lambda: pd.DataFrame({"a":[None, 1], "b":[True, 1.0]}, dtype=object).max(axis=None)),
 ("tie rows min obj", lambda: pd.DataFrame({"a":[0, None], "b":[False, 0.0]}, dtype=object).min(axis=None)),
 ("big mean", lambda: D([1e16] + [1.0]*9 + [None] + [-1e16]).mean(axis=None)),
]
for n, f in cases:
    print(n, "|", show(f))
