# The "sage" family of the Smith corpus: Sage 10.10's random_matrix(ZZ, n) under set_random_seed(7000 + n),
# written as gen.py writes its cases.   sage bench/smith/gen_sage.sage OUTDIR
import hashlib, json, os, sys
outdir = sys.argv[1]
sums = []
for n in map(int, [10, 25, 50, 100, 200]):
    seed = int(7000 + n)
    set_random_seed(seed)
    a = random_matrix(ZZ, n)
    cid = "sage_%dx%d" % (n, n)
    data = json.dumps({"id": cid, "family": "sage", "rows": n, "cols": n, "seed": seed,
                       "m": [[int(x) for x in r] for r in a.rows()]}, separators=(",", ":"))
    open(os.path.join(outdir, cid + ".json"), "w").write(data)
    sums.append("%s  %s.json" % (hashlib.sha256(data.encode()).hexdigest(), cid))
open(os.path.join(outdir, "SHA256SUMS.sage"), "w").write("\n".join(sums) + "\n")
print("\n".join(sums))
