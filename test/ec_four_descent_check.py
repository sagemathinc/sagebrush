# Check 4-descent (lib/_sage_ec_four.py, through rank_bounds) against
# Cremona's allbsd table (oracle data, given as the first argument), for
# curves without rational 2-torsion whose analytic Sha has even order:
#   python3 test/ec_four_descent_check.py ALLBSD NMIN NMAX [STEP]
# (CPython with the sagebrush package; or node build/cli/pyjs.cjs ...)
#
# For each curve: the 2-descent bounds, the bounds after 4-descent, and:
# - never below the rank (an upper bound under r is a bug);
# - with |Sha| = n^2 and v_2(n) = 1, Sha[2] = (Z/2)^2 has no element of
#   order 4 and the Cassels pairing on it is nondegenerate, so no
#   nontrivial Sha class lifts: when the 2-descent was proved and found its
#   quartics, the upper bound after 4-descent must equal the rank.  (Curves
#   whose 2-descent took the cubic field, with no quartics to descend from,
#   are counted apart: 4-descent is not tried there yet.)
import sys, time, math, json
try:
    from sagebrush.sage import EllipticCurve  # CPython
except ImportError:
    from sage.all import EllipticCurve        # the Sage layer under pyjs

path, lo, hi = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
step = int(sys.argv[4]) if len(sys.argv) > 4 else 1
n = bad = tight = loose = skipped = cubic = 0
t0 = time.time()
for i, line in enumerate(open(path).read().split("\n")):
    f = line.split()
    if not f or i % step or not (lo <= int(f[0]) <= hi) or int(f[5]) % 2 == 0:
        continue
    sha = round(float(f[10]))
    m = math.isqrt(sha)
    if m * m != sha or m % 2:
        continue
    a = [int(x) for x in f[3].strip("[]").split(",")]
    r = int(f[4])
    v2 = 0
    while m % 2 == 0:
        m //= 2
        v2 += 1
    lab = f[0] + f[1] + f[2]
    E = EllipticCurve(a)
    try:
        d = E._general_two_descent()
        two = d["rank_bounds"]
        b = E.rank_bounds()
    except (NotImplementedError, ArithmeticError) as e:
        skipped += 1
        print(json.dumps({"label": lab, "skipped": str(e)[:120]}))
        continue
    n += 1
    row = {"label": lab, "rank": r, "v2": v2, "two": list(two), "four": list(b),
           "proved": bool(d.get("certified")) and not d.get("assumes")}
    if b[1] < r or b[0] > r:
        bad += 1
        row["BAD"] = True
    elif v2 == 1 and row["proved"] and d.get("algorithm") == "cubic":
        cubic += 1
        row["cubic"] = True
    elif v2 == 1 and row["proved"]:
        if b[1] == r:
            tight += 1
        else:
            loose += 1
            row["LOOSE"] = True
    print(json.dumps(row))
print("curves %d, wrong %d, tight (v2 = 1) %d, loose (v2 = 1) %d, cubic route (v2 = 1, not tried) %d, skipped %d, %.1f s"
      % (n, bad, tight, loose, cubic, skipped, time.time() - t0))
sys.exit(1 if bad or loose else 0)
