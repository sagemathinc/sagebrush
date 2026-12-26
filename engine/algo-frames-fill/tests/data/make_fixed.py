"""Fixed answers for tests/fixed.rs, from the definitions of SPEC.md, section 2, in exact rational numbers (fractions.Fraction); shares no code with src/ or
check/, and asks no other system. Usage: python3 make_fixed.py > fixed.txt
A line: kind|values|missing|index|codes|limit|direction|area|gap|below|above|duplicates|extra|answer|states. kind: source, double (f64 values), whole (i64 values, f64
answers), int (i64 answers). index: p, i:..., f:...; codes: empty = no groups, else count 3; extra: copying rule or rounding; states: K, F, M."""
import math, random
from fractions import Fraction as Q
R = random.Random(20261226); INF = math.inf

def rounded(q):  # int / int is rounded correctly in Python, subnormals included
    try: v = q.numerator / q.denominator
    except OverflowError: return INF if q > 0 else -INF
    return -0.0 if v == 0 and q < 0 else v
def dist(a, b):
    if a == b: return Q(0)
    return INF if math.isinf(a) or math.isinf(b) else abs(Q(b) - Q(a))
def bits(v): return (v, math.copysign(1, v))

def places(c):
    """row -> ("at", row) | ("between", lower, upper) | ("line", lower, upper), for every row that may be filled and has a place"""
    n = len(c["missing"]); out = {}; pos = [0] * n
    for g in sorted({k for k in c["codes"] or [0] * n if k >= 0}):
        rows = [r for r in range(n) if (c["codes"] or [0] * n)[r] == g]
        for i, r in enumerate(rows): pos[r] = i
        x = pos if c["index"] is None else c["index"]
        known = [i for i, r in enumerate(rows) if not c["missing"][r]]
        K = sorted((rows[i] for i in known), key=lambda r: x[r])  # sorted() is stable
        for i, r in enumerate(rows):
            if not c["missing"][r]: continue
            b = max((k for k in known if k < i), default=None); a = min((k for k in known if k > i), default=None)
            if a is None and b is None: continue
            first, last = (0 if b is None else b + 1), (len(rows) - 1 if a is None else a - 1); m = last - first + 1
            inside = a is not None and b is not None
            if c["gap"]:
                kind, d = c["gap"]
                if kind == "rows": size = m
                elif not inside and m == 1: size = 0
                else: size = dist(x[rows[first if b is None else b]], x[rows[last if a is None else a]])
                if size > d: continue
            if c["area"] == "inside" and not inside or c["area"] == "outside" and inside: continue
            l = INF if c["limit"] is None else c["limit"]
            if not (c["dir"] != "backward" and b is not None and i - first + 1 <= l or c["dir"] != "forward" and a is not None and last - i + 1 <= l): continue
            same = [k for k in K if x[k] == x[r]]; low = [k for k in K if x[k] < x[r]]; high = [k for k in K if x[k] > x[r]]
            up = lambda s: [k for k in s if x[k] == x[s[0]]][0]
            if same: out[r] = ("at", same[-1] if c["dup"] == "last" else same[0])
            elif low and high: out[r] = ("between", low[-1], high[0])
            else:
                rule = c["above"] if low else c["below"]
                if rule == "hold": out[r] = ("at", low[-1] if low else high[0])
                if rule == "extrapolate":
                    far = x[K[-1] if low else K[0]]; rest = [k for k in K if x[k] != far]; end = [k for k in K if x[k] == far]
                    if rest: out[r] = ("line", rest[-1], end[0]) if low else ("line", end[-1], rest[0])
    return out, x, pos

def solve(c):
    n = len(c["missing"]); P, x, _ = places(c); grouped = [k >= 0 for k in c["codes"] or [0] * n]; v = c["values"]; kind = c["kind"]
    ans, st = [], []
    for r in range(n):
        if kind == "source":
            a = r if grouped[r] and not c["missing"][r] else -1
            if r in P:
                p = P[r]
                if p[0] == "at": a = p[1]
                else:
                    dl, dh = dist(x[p[1]], x[r]), dist(x[r], x[p[2]])
                    low = {"previous": True, "next": False, "lower": dl <= dh, "upper": dl < dh}[c["extra"]]
                    a = p[1] if low else p[2]
            ans.append(a); continue
        none = 0 if kind == "int" else math.nan; a, s = none, "M"
        if grouped[r] and not c["missing"][r]: a, s = v[r], "K"
        elif r in P:
            p = P[r]; s = "F"
            if p[0] == "at": a = v[p[1]]
            else:
                x0, x1, y0, y1 = x[p[1]], x[p[2]], v[p[1]], v[p[2]]
                if p[0] == "line" and any(math.isinf(q) or q != q for q in (x0, x1, y0, y1, x[r])): a = None
                elif math.isinf(x0) or math.isinf(x1): a = None if math.isinf(x0) and math.isinf(x1) else y0 if math.isinf(x1) else y1
                elif y0 != y0 or y1 != y1: a = None
                elif math.isinf(y0) or math.isinf(y1): a = None if y0 == -y1 else y0 if math.isinf(y0) else y1
                elif kind != "int" and bits(y0) == bits(y1): a = y0
                else:
                    q = (Q(y0) * (Q(x1) - Q(x[r])) + Q(y1) * (Q(x[r]) - Q(x0))) / (Q(x1) - Q(x0))
                    a = rounded(q) if kind != "int" else {"down": math.floor, "zero": math.trunc, "even": round}[c["extra"]](q)
            if a is None or a != a or kind == "int" and not -2**63 <= a < 2**63: a, s = none, "M"
        if kind == "whole" and s != "M": a = rounded(Q(a)) if not isinstance(a, float) else a
        ans.append(a); st.append(s)
    return ans, "".join(st)

BIG = 2**63 - 1; TOP = float.fromhex("0x1.fffffffffffffp1023")
def values(kind, n):
    k = R.randrange(5)
    if kind in ("whole", "int"): return [[R.randint(-9, 9), R.randint(-10**6, 10**6), R.randint(-2**63, BIG), 1766707200 * 10**9 + R.randrange(10**15), R.choice([BIG, -2**63, 1 - 2**63, 2**53 + 1])][k] for _ in range(n)]
    return [[float(R.randint(-9, 9)), R.uniform(-99, 99), R.gauss(0, 1) * 10.0 ** R.randint(-300, 300), R.choice([TOP, -TOP, 5e-324, -5e-324, 0.0, -0.0, 2.0**-1022, 1.0]), R.choice([INF, -INF, math.nan, 1.0, -2.5])][k] for _ in range(n)]
def index(n):
    k = R.randrange(9)
    if k < 2: return "p", None
    if k < 6: t = "i"; x = [[R.randint(-30, 30), 2**62 + R.randint(0, 40), R.choice([BIG, -2**63, 0, 7]) ^ R.randrange(9), R.randint(0, 6)][k - 2] for _ in range(n)]
    else: t = "f"; x = [[R.randint(0, 40) / 8, R.gauss(0, 1) * 10.0 ** R.randint(-9, 9), R.choice([INF, -INF, TOP, -TOP, 5e-324, 0.0, 1.0, 1e308])][k - 6] for _ in range(n)]
    return t, sorted(x) if R.random() < .7 else x
def text(v): return ",".join("nan" if q != q else repr(q) for q in v)

print("# Python fractions, seed 20261226")
for t in range(1000):
    kind = ["source", "double", "whole", "int"][t % 4]; n = R.randint(4, 12); t_, x = index(n)
    while kind == "int" and t_ == "f": t_, x = index(n)
    p = R.choice([.35, .6, .8]); c = dict(kind=kind, values=values(kind, n) if kind != "source" else [], missing=[R.random() < p for _ in range(n)], index=x)
    c["codes"] = [R.randint(-1, 2) for _ in range(n)] if R.random() < .25 else None
    c["limit"] = R.choice([None, None, None, 0, 1, 2, 3]); c["dir"] = R.choice(["forward", "backward", "both", "both"]); c["area"] = R.choice([None, None, None, "inside", "outside"])
    ends = ["leave", "hold"] + ["extrapolate"] * 2 * (kind != "source"); c["below"], c["above"] = R.choice(ends), R.choice(ends); c["dup"] = R.choice(["first", "last"])
    groups = [[r for r in range(n) if (c["codes"] or [0] * n)[r] == g] for g in range(3)]
    ordered = x is None or all(x[a] <= x[b] for g in groups for a, b in zip(g, g[1:]))
    gaps = [None, None, None, ("rows", R.randint(1, 4))] + [("float", R.choice([.5, 1.25, 2.0, 1e9, TOP, INF])) if t_ == "f" else ("span", R.choice([1, 2, 3, 5, 20, 2**63]))] * ordered
    c["gap"] = R.choice(gaps); c["extra"] = {"source": R.choice(["previous", "next", "lower", "upper"]), "int": R.choice(["down", "zero", "even"])}.get(kind, "")
    a, s = solve(c); gap = "" if not c["gap"] else f"{c['gap'][0]}:{c['gap'][1]!r}"
    print("|".join([kind, text(c["values"]), "".join("01"[m] for m in c["missing"]), "p" if x is None else t_ + ":" + text(x), text(c["codes"] or []), "" if c["limit"] is None else str(c["limit"]), c["dir"], c["area"] or "", gap, c["below"], c["above"], c["dup"], c["extra"], text(a), s]))
