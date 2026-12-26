"""Black-box answers of pandas 3.1.0. Usage: make_pandas.py CASES SEED > pandas.txt   (needs scipy for nearest, zero, slinear)
A line: method|limit|direction|area|index|codes|values|answer ; index p = position, codes empty = no groups, n = missing, E = refused for a repeated index."""
import sys, warnings, random
import numpy as np, pandas as pd
warnings.simplefilter("ignore")
N, seed = int(sys.argv[1]), int(sys.argv[2]); R = random.Random(seed); nan = np.nan
def f(x): return "n" if x != x else repr(int(x)) if x == int(x) and abs(x) < 1e15 else repr(float(x))
def j(v): return ",".join(map(str, v))
print("# pandas", pd.__version__, "numpy", np.__version__, "seed", seed)
M = ["ffill", "bfill", "linear", "index", "values", "time", "nearest", "zero", "slinear", "gffill", "gbfill", "datetime"]
D = [None, "forward", "backward", "both"]; A = [None, "inside", "outside"]; L = [None, 1, 2, 3]
k = 0
while k < N:
    m = M[k % len(M)]; n = R.randint(0, 12) if R.random() < .9 else R.randint(13, 40)
    p = R.choice([0, .2, .5, .8]); v = [nan if R.random() < p else float(R.randint(-9, 9)) if R.random() < .7 else round(R.uniform(-99, 99), 3) for _ in range(n)]
    lim, d, a = R.choice(L), R.choice(D), R.choice(A); ix = codes = ""; s = pd.Series(v, dtype=float)
    if m in ("ffill", "bfill"): d = "-"; o = getattr(s, m)(limit=lim, limit_area=a)
    elif m in ("gffill", "gbfill"):
        d, a = "-", None; codes = [R.randint(-1, 3) for _ in range(n)]
        o = getattr(s.groupby([nan if c < 0 else c for c in codes] if n else np.array([], float)), m[1:])(limit=lim)
        codes = j(codes)
    elif m == "linear": o = s.interpolate(limit=lim, limit_direction=d, limit_area=a)
    elif m == "datetime":
        v = [x if x != x else float(int(x)) for x in v]; s = pd.Series([pd.NaT if x != x else pd.Timestamp(int(x), unit="ns") for x in v], dtype="datetime64[ns]")
        o = s.interpolate(limit=lim, limit_direction=d, limit_area=a); o = pd.Series([nan if q else float(i) for q, i in zip(o.isna(), o.astype("int64"))], dtype=float)
    else:
        if m != "time" and len([x for x in v if x == x]) < 2: continue
        kind = R.choice(["up", "up", "mixed", "dup"])
        if kind == "dup": x = sorted(R.randint(0, 10) for _ in range(n))
        else:
            x = R.sample(range(-60, 60), n); x = x if kind == "mixed" and m != "time" else sorted(x)
            if m != "time" and R.random() < .3: x = [q / 8 for q in x]
        s.index = pd.to_datetime(x, unit="s") if m == "time" else x
        ix = j(map(f, x))
        try: o = s.interpolate(method=m, limit=lim, limit_direction=d, limit_area=a)
        except ValueError as e:
            if "not have duplicates" not in str(e): raise
            o = None
    print("|".join([m, str(lim or ""), d or "forward" if d != "-" or m in ("ffill", "gffill") else "backward", a or "", ix or "p", codes, j(map(f, v)), "E" if o is None else j(map(f, o))]).replace("|-|", "|forward|")); k += 1
