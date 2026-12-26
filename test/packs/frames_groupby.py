# Groups of rows and values per group (engine/algo-frames-groupby through lib/_packs/frames_groupby.py), and MATLAB's findgroups,
# splitapply and accumarray, which ask these kernels.  frames_groupby.expected is this program's output under CPython,
# where the answers are pandas 3.1.2's and NumPy 2.5.1's, or exact fractions: python3 frames_groupby.py
import hashlib, random
from fractions import Fraction
import numpy as np

try:
    from _packs import frames_groupby as g
except ImportError:
    g = None
    import pandas as pd

nan, inf = float("nan"), float("inf")
r = random.Random(7)


def text(x):
    return "-" if x is None or x != x else "%.10g" % (x + 0.0)


def show(tag, x, ok=None):
    x = np.asarray(x).tolist()
    if ok is not None:
        x = [v if o else None for v, o in zip(x, np.asarray(ok).tolist())]
    s = " ".join(map(text, x))
    print(f"{tag} {len(x)} {s if len(s) < 60 else hashlib.sha256(s.encode()).hexdigest()[:16]}".rstrip())


def refused(tag, f, reference):
    try:
        f() if g else None
        print(tag, "nothing" if g else reference)
    except Exception as e:
        print(tag, type(e).__name__)


# --- group numbers: each kind of key, sorted or not, missing keys left out or not
def keys(n):
    return {"float": np.array([r.choice([nan, 0.0, -0.0, inf, -inf, 1.5, -2.0]) for _ in range(n)]),
            "int": np.array([r.randrange(-3, 4) for _ in range(n)]),
            "single": np.array([r.randrange(9) / 8 for _ in range(n)], dtype=np.float32),
            "bool": np.array([r.random() < 0.5 for _ in range(n)], dtype=bool),
            "many": np.array([r.random() for _ in range(n)])}


for n in (0, 1, 7, 300):
    k = keys(n)
    for names in (("float",), ("int",), ("many",), ("float", "int"), ("single", "bool", "float"), ("many", "int")):
        for sort in (True, False):
            for drop in (True, False):
                ks = [k[x] for x in names]
                if g:
                    ids, first = g.numbers(ks, sort=sort, dropna=drop)
                else:
                    ids = pd.DataFrame(dict(enumerate(ks))).groupby(list(range(len(ks))), sort=sort, dropna=drop).ngroup().to_numpy()
                    ids = np.where(np.isnan(ids.astype(float)), -1, ids).astype(int)
                    first = [ids.tolist().index(j) for j in range(ids.max() + 1 if n else 0)]
                show(f"numbers {n} {'+'.join(names)} {sort:d}{drop:d}", ids)
                show("first", first)
# twenty keys; a flag says that a cell is missing
bits = [np.array([x >> b & 1 for x in (0, 1 << 19, 5, 5 | 1 << 19, 5)]) for b in range(20)]
show("twenty keys", g.numbers(bits, sort=False)[0] if g else [0, 1, 2, 3, 2])
show("flags", g.numbers([[4, 4, 2]], valid=[[True, False, True]])[0] if g else [1, -1, 0])

# --- values per group and per row
n, G = 300, 20
ids = np.array([r.randrange(-1, G - 5) for _ in range(n)])
inside = ids >= 0
columns = {"float": np.array([nan if r.random() < 0.2 else r.randrange(-40, 41) / 8 for _ in range(n)]),
           "int": np.array([r.randrange(-3, 4) for _ in range(n)]),
           "bool": np.array([r.random() < 0.8 for _ in range(n)], dtype=bool)}
other = np.array([r.randrange(-40, 41) / 8 for _ in range(n)])
members = [np.flatnonzero(ids == j).tolist() for j in range(G)]


def cells(x, p):
    return [Fraction(float(x[i])) for i in p if x[i] == x[i]]


def var(c, ddof):
    m = sum(c) / len(c) if c else 0
    return float(sum((x - m) ** 2 for x in c) / (len(c) - ddof)) if len(c) > ddof else nan


def skew(c):
    n = len(c)
    if n < 3 or min(c) == max(c):
        return nan
    m = sum(c) / n
    return round((n * (n - 1)) ** 0.5 / (n - 2) * float(sum((x - m) ** 3 for x in c) / n) / float(sum((x - m) ** 2 for x in c) / n) ** 1.5, 8)


def product(c):
    x = Fraction(1)
    for y in c:
        x *= y
    return float(x)


def quantile(c, p):
    return float(np.quantile(np.array([float(x) for x in c]), p)) if c else nan


def among(c):  # (the smallest of the most frequent)
    return min(c, key=lambda x: (-c.count(x), x)) if c else nan


def at(x, p, k):
    return x[p[k]] if -len(p) <= k < len(p) else nan


AGGREGATES = {
    "size": lambda x, p, c: len(p), "count": lambda x, p, c: len(c), "sum": lambda x, p, c: sum(c), "prod": lambda x, p, c: product(c),
    "mean": lambda x, p, c: sum(c) / len(c) if c else nan, "var": lambda x, p, c: var(c, 1), "std": lambda x, p, c: var(c, 1) ** 0.5,
    "skew": lambda x, p, c: skew(c), "min": lambda x, p, c: min(c, default=nan), "max": lambda x, p, c: max(c, default=nan),
    "idxmin": lambda x, p, c: next((i for i in p if x[i] == min(c)), nan) if c else nan,
    "idxmax": lambda x, p, c: next((i for i in p if x[i] == max(c)), nan) if c else nan,
    "any": lambda x, p, c: any(c), "all": lambda x, p, c: all(c), "median": lambda x, p, c: quantile(c, 0.5),
    "nunique": lambda x, p, c: len(set(c)), "first": lambda x, p, c: c[0] if c else nan, "last": lambda x, p, c: c[-1] if c else nan}
for kind, x in columns.items():
    for how, f in AGGREGATES.items():
        if how == "prod" and kind == "int":
            x = np.where(x == 0, 1, np.sign(x))
        y = g.aggregate(ids, G, x, how) if g else ([float(f(x, p, cells(x, p))) for p in members],)
        show(f"{how} {kind}", *(y if how != "skew" else [np.round(y[0], 8)]))
    for ddof in (0, 2):
        show(f"var {ddof} {kind}", *(g.aggregate(ids, G, x, "var", ddof) if g else [[var(cells(x, p), ddof) for p in members]]))
    for k in (0, 3, -2, 400):
        show(f"nth {k} {kind}", *(g.aggregate(ids, G, x, "nth", k) if g else [[at(*(lambda c: (c, range(len(c))))(cells(x, p)), k) for p in members]]))
        show(f"nth_row {k} {kind}", *(g.aggregate(ids, G, x, "nth_row", k) if g else [[float(at(x, p, k)) for p in members]]))
    show(f"min_count {kind}", *(g.aggregate(ids, G, x, "sum", min_count=13) if g else
                              [[float(sum(c)) if len(c) >= 13 else nan for c in (cells(x, p) for p in members)]]))
    fours = np.arange(n) // 4
    show(f"skipna {kind}", *(g.aggregate(fours, n // 4, x, "max", skipna=False) if g else
                           [[float(max(q)) if all(v == v for v in q) else nan for q in np.reshape(x, (-1, 4)).tolist()]]))
    ps = [0, 0.1, 0.5, 0.75, 1]
    for p, q in zip(ps, g.quantiles(ids, G, x, ps) if g else [[quantile(cells(x, m), p) for m in members] for p in ps]):
        show(f"quantile {p} {kind}", q)
    m = g.mode(ids, G, x) if g else ([float(among(cells(x, p))) for p in members], None,
                                     [cells(x, p).count(among(cells(x, p))) for p in members])
    show(f"mode {kind}", m[0], m[1])
    show("counts", m[2])
    if g:
        show(f"covariance {kind}", g.covariance(ids, G, x, other))
        show("correlation", g.correlation(ids, G, x, other))
    else:
        d = pd.DataFrame({"x": x.astype(float), "y": other})
        parts = [d.iloc[p] for p in members]
        show(f"covariance {kind}", [q.x.cov(q.y) for q in parts])
        show("correlation", [q.x.corr(q.y) if len(q) > 1 else nan for q in parts])
    s = None if g else pd.Series(x.astype(float) if kind == "bool" else x).groupby(np.where(inside, ids, G))
    for how, args in (("cumcount", ()), ("cumsum", ()), ("cumprod", ()), ("cummin", ()), ("cummax", ()), ("shift", (1,)), ("shift", (-9,)),
                      ("diff", (2,)), ("diff", (12,)), ("pct_change", (1,))):
        y = x if how != "cumprod" else np.sign(x.astype(float))
        if how == "pct_change":
            y = np.where(x.astype(float) == 0, 1, x.astype(float))
        if g:
            show(f"{how} {args} {kind}", *g.running(ids, G, y, how, *args))
        else:
            z = pd.Series(y.astype(float)).groupby(np.where(inside, ids, G))
            z = z.pct_change(*args, fill_method=None) if how == "pct_change" else getattr(z, how)(*args)
            show(f"{how} {args} {kind}", z, inside)
    for method in ("average", "min", "max", "dense", "ordinal"):
        for down in (False, True):
            show(f"rank {method} {down:d} {kind}", *(g.rank(ids, G, x, method, down) if g else
                                                  (s.rank(method="first" if method == "ordinal" else method, ascending=not down), inside)))
    z = [] if g else [(float(x[i]) - float(sum(cells(x, members[j])) / len(cells(x, members[j])))) / var(cells(x, members[j]), 1) ** 0.5
                      if j >= 0 and x[i] == x[i] and var(cells(x, members[j]), 1) > 0 else nan for i, j in enumerate(ids.tolist())]
    show(f"zscore {kind}", [round(v, 8) for v in (g.running(ids, G, x, "zscore")[0].tolist() if g else z)])
starts, rows = g.rows(ids, G) if g else (np.cumsum([0] + [len(p) for p in members]), sum(members, []))
show("starts", starts)
show("rows", rows)

# --- integers are exact or refused, sums are compensated, and what doesn't fit is said
print("large", int(g.aggregate([0, 0, 0], 1, [2 ** 53 - 1, 1, -5], "sum")[0][0] if g else 2 ** 53 - 5))
show("cancels", *(g.aggregate([0, 0, 0], 1, [1e16, 1.0, -1e16], "sum") if g else [[1.0]]))
show("scaled", *(g.aggregate([0, 0], 1, [1e200, 3e200], "std") if g else [[2 ** 0.5 * 1e200]]))
refused("overflow", lambda: g.aggregate([0] * 9, 1, np.array([2 ** 60] * 9), "sum"), "OverflowError")
refused("not a double", lambda: g.aggregate([0, 0], 1, np.array([2 ** 53 - 1, 2 ** 53 - 2]), "sum"), "NotImplementedError")
refused("no key", lambda: g.numbers([]), "ValueError")
refused("lengths", lambda: g.numbers([[1, 2], [1]]), "ValueError")
refused("text", lambda: g.numbers([["a", "b"]]), "TypeError")
refused("group number", lambda: g.rows([0, 2], 2), "ValueError")
refused("probability", lambda: g.quantiles([0], 1, [1.0], [1.5]), "ValueError")
refused("cells", lambda: g.aggregate([0, 0], 1, [1.0], "sum"), "ValueError")

# --- a call that memory allows is never refused halfway: at the least bound that takes it, it runs
if g:
    import _algos, _skltree
    x, fine = np.sin(np.arange(30000.0)), []
    for k, lengths, numbers, f in ((1, (30000, 0), (30000, 1, 1, 1), lambda: g.numbers([x])),
                                   (3, (90000, 0), (30000, 3, 1, 1), lambda: g.numbers([x, x, x])),
                                   ("var", (30000, 30000, 0), (90000, 5, 1, 0, 0, 0), lambda: g.aggregate(np.arange(30000), 90000, x, "var")),
                                   ("rank", (30000, 30000, 0), (30000, 10, 0, 0), lambda: g.rank(np.arange(30000), 30000, x))):
        lo, hi = 1.2e6, 1e9
        while hi > lo * 1.01:
            _skltree._test_bound(int((lo * hi) ** 0.5))
            try:
                _algos.room("frames", {1: "group", 3: "group", "var": "aggregate", "rank": "running"}[k], lengths, numbers)
                hi = (lo * hi) ** 0.5
            except MemoryError:
                lo = (lo * hi) ** 0.5
        _skltree._test_bound(int(hi))
        fine.append(len(f()[0]))
    _skltree._test_bound(None)
    print("memory", fine)
else:
    print("memory", [30000, 30000, 90000, 30000])

# --- MATLAB's functions, with the kernels and without them (a page without a connection)
if g:
    import sys
    import _matlab as m
    asked, calls = [0], (g.numbers, g.aggregate)
    def counted(f):
        def call(*a, **k):
            asked[0] += 1
            return f(*a, **k)
        return call
    g.numbers, g.aggregate = map(counted, calls)
def column(x):
    return np.array([x])
def flat(x):
    return np.asarray(x).reshape(-1)
n = 520
a = np.array([r.choice([nan, 0.0, -0.0, 3.0, -1.0, inf]) for _ in range(n)])
b = np.array([r.randrange(40) / 4 for _ in range(n)])
v = np.array([nan if r.random() < 0.3 else r.randrange(-99, 99) / 4 for _ in range(n)])
at = np.array([r.randrange(1, 90) for _ in range(n)])
for kernels in (True, False):
    if g and not kernels:
        held = {k: sys.modules.pop(k) for k in ("_packs", "_packs.frames_groupby")}
        sys.modules["_packs"] = None
    if g:
        N, A, B = m._B["findgroups"].call(3, [column(a), column(b)])
        one = m._B["findgroups"].call(1, [column(b)])
        top = m._B["splitapply"].call(1, [m._B["max"], column(v), one])
        least = m._B["accumarray"].call(1, [column(at), column(v), np.array([[95.0], [1.0]]), m._B["min"], -7.0])
    else:
        d = pd.DataFrame({"a": a, "b": b}).groupby(["a", "b"])
        N = d.ngroup() + 1.0
        A, B = zip(*sorted({(x + 0.0, y) for x, y in zip(a.tolist(), b.tolist()) if x == x}))
        s = pd.Series(v)
        one = pd.Series(b).groupby(b).ngroup() + 1.0
        top = s.groupby(b).max()
        least = s.groupby(at).min().reindex(range(1, 96), fill_value=-7.0)
    for tag, x in (("findgroups", N), ("A", A), ("B", B), ("one", one), ("splitapply", top), ("accumarray", least)):
        show(tag, flat(x))
    print("asked", asked[0] if g else 4)
