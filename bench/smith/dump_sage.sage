# Sage 10.10's (D, U, V) for the corpus cases of size at most MAXN, in the result format check.py reads:
# the checker's self-test corrupts them.   sage bench/smith/dump_sage.sage CORPUSDIR OUTDIR [MAXN]
import json, os, sys, glob
corpus, outdir = sys.argv[1], sys.argv[2]
maxn = int(sys.argv[3]) if len(sys.argv) > 3 else 25
os.makedirs(outdir, exist_ok=True)
for path in sorted(glob.glob(os.path.join(corpus, "*.json"))):
    c = json.load(open(path))
    if max(c["rows"], c["cols"]) > maxn:
        continue
    a = matrix(ZZ, c["rows"], c["cols"], c["m"])
    D, U, V = a.smith_form()
    rows = lambda m: [[int(x) for x in r] for r in m.rows()]
    json.dump({"id": c["id"], "D": rows(D), "U": rows(U), "V": rows(V)}, open(os.path.join(outdir, c["id"] + ".json"), "w"))
    print(c["id"])
