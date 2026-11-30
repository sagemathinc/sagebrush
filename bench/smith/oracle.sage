# Sage 10.10 reference for the Smith corpus: the minimum of `repeats` timings of smith_form() (with U, V)
# and of elementary_divisors(), and Sage's diagonal.   sage bench/smith/oracle.sage CORPUSDIR OUT.json [MAXN [CAP]]
# A case over CAP seconds (default 600) is recorded as {"over_cap_s": CAP}.  OUT.json is rewritten after each case.
import json, os, sys, time, glob
corpus, out = sys.argv[1], sys.argv[2]
maxn = int(sys.argv[3]) if len(sys.argv) > 3 else 10**9
cap = int(sys.argv[4]) if len(sys.argv) > 4 else 600
from sage.version import version as sage_version
res = {"sage": sage_version, "cases": {}}
for path in sorted(glob.glob(os.path.join(corpus, "*.json"))):
    c = json.load(open(path))
    if max(c["rows"], c["cols"]) > maxn:
        continue
    a = matrix(ZZ, c["rows"], c["cols"], c["m"])
    big = max(c["rows"], c["cols"]) >= 100
    reps = 1 if big else 3
    ts, te = [], []
    try:
        alarm(cap)
        for _ in range(reps):
            # a fresh matrix for each call: Sage caches results on the matrix
            b = matrix(ZZ, c["rows"], c["cols"], c["m"])
            t = time.time(); D, U, V = b.smith_form(); ts.append(time.time() - t)
            b = matrix(ZZ, c["rows"], c["cols"], c["m"])
            t = time.time(); e = b.elementary_divisors(); te.append(time.time() - t)
        cancel_alarm()
    except AlarmInterrupt:
        res["cases"][c["id"]] = {"over_cap_s": int(cap)}
        print(c["id"], "over the cap", flush=True)
        json.dump(res, open(out, "w"), indent=1)
        continue
    assert U * a * V == D
    k = min(c["rows"], c["cols"])
    res["cases"][c["id"]] = {"smith_form_s": min(ts), "elementary_divisors_s": min(te), "repeats": int(reps),
                             "diagonal": [str(D[i, i]) for i in range(k)], "elementary_divisors": [str(x) for x in e],
                             "U_maxbits": int(max([x.nbits() for x in U.list()] or [0])), "V_maxbits": int(max([x.nbits() for x in V.list()] or [0]))}
    print(c["id"], "%.3f %.3f" % (min(ts), min(te)), flush=True)
    json.dump(res, open(out, "w"), indent=1)
