# PARI's lindep(v, D) through Sage, on the values "v" of the integer-relation cases:
#   $SAGE drivers/pari_lindep.sage INPUTS_DIR OUT_JSON [ID ...]
# (run-relations.sh preparses it once and runs the .sage.py, so that parallel
# runs never rewrite the same file.)
#
# realprecision is set to D + 20 digits, the decimal strings are read by PARI
# (untimed), and only v.lindep(D) is timed: the minimum of 3 runs, 1 when the
# first takes over 10 s, none after the runs add up to BENCH_CAP seconds
# (default 300); a first run over BENCH_CAP is a timeout. The output is the
# returned vector, as decimal strings. lindep always returns some vector, so
# on the no-relation cases check_relations.py tests it at a higher precision.
import json
import os
import sys
import time

CAP = float(os.environ.get("BENCH_CAP", "300"))
SLOW = 10.0


def solve(inp):
    D = int(inp["digits"])
    pari.set_real_precision(D + 20)
    times = []
    total = 0.0
    x = None
    while True:
        v = pari("[" + ",".join(inp["v"]) + "]")
        t0 = time.perf_counter()
        x = v.lindep(D)
        dt = time.perf_counter() - t0
        times.append(dt)
        total += dt
        if dt > CAP:
            return {"status": "timeout", "time": dt, "times": times, "error": "one run took %.1f s, over the %d s cap" % (dt, CAP)}
        if len(times) >= 3 or times[0] > SLOW or total > CAP:
            break
    return {"status": "ok", "time": min(times), "times": times, "output": [str(c) for c in x]}


def main(argv):
    if len(argv) < 3:
        print("usage: %s INPUTS_DIR OUT_JSON [ID ...]" % argv[0])
        sys.exit(2)
    indir, outpath = argv[1], argv[2]
    ids = argv[3:] or json.load(open(os.path.join(indir, "problems.json")))
    from sage.version import version as sv
    doc = {"system": "pari-lindep", "version": "PARI %s (SageMath %s)" % (".".join(str(c) for c in pari.version()), sv),
           "results": {}}
    for pid in ids:
        inp = json.load(open(os.path.join(indir, pid + ".json")))
        if "v" not in inp:
            r = {"status": "not supported", "error": "lindep is only run on the integer-relation cases"}
        else:
            try:
                r = solve(inp)
            except Exception as e:
                r = {"status": "error", "error": ("%s: %s" % (type(e).__name__, e))[:1000]}
        doc["results"][pid] = r
        print("%-10s %-10s %s" % (pid, r["status"], ("%.4f s" % r["time"]) if "time" in r else r.get("error", "")[:100]))
        sys.stdout.flush()
        with open(outpath, "w") as fh:
            json.dump(doc, fh)


main(sys.argv)
