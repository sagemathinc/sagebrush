#!/usr/bin/env python3
"""flatter's command-line tool on the integer-relation lattices.

    OMP_NUM_THREADS=1 python3 drivers/flatter.py INPUTS_DIR OUT_JSON ID [ID ...]

Runs `flatter` (keeganryan/flatter, built from source by ../run-relations.sh;
LGPL, only built and run) with the basis in fplll's format on stdin and reads
the reduced basis from stdout. FLATTER_ARGS (default empty: flatter's default
quality, RHF 1.0219) adds options, e.g. "-delta 0.99". The time is the whole
process, start-up and I/O included, as for ../../drivers/fplll.py, with the
same rule: the minimum of 3 runs, 1 when the first takes over 10 s, no more
once the runs add up to BENCH_CAP seconds (default 300), and a first run over
BENCH_CAP is a timeout. OMP_NUM_THREADS and OPENBLAS_NUM_THREADS are forced
to 1: flatter is multi-threaded otherwise.
"""
import json
import os
import re
import shlex
import subprocess
import sys
import time

CAP, SLOW = float(os.environ.get("BENCH_CAP", "300")), 10.0
FLATTER = os.environ.get("FLATTER", "flatter")
ARGS = shlex.split(os.environ.get("FLATTER_ARGS", ""))
ENV = dict(os.environ, OMP_NUM_THREADS="1", OPENBLAS_NUM_THREADS="1")


def parse(text):
    rows = [re.findall(r"-?\d+", line) for line in text.splitlines()]
    return [r for r in rows if r]


def main():
    indir, outpath, ids = sys.argv[1], sys.argv[2], sys.argv[3:]
    ver = "flatter %s" % os.environ.get("FLATTER_COMMIT", "(commit unknown)")
    if ARGS:
        ver += " " + " ".join(ARGS)
    doc = {"system": "flatter", "version": ver, "results": {}}
    for pid in ids:
        inp = json.load(open(os.path.join(indir, pid + ".json")))
        if "m" not in inp:
            doc["results"][pid] = {"status": "not supported", "error": "flatter is only run on lattices"}
            continue
        text = "[" + "\n".join("[" + " ".join(row) + "]" for row in inp["m"]) + "]\n"
        times = []
        while True:
            t0 = time.perf_counter()
            p = subprocess.run([FLATTER] + ARGS, input=text, capture_output=True, text=True, env=ENV)
            dt = time.perf_counter() - t0
            times.append(dt)
            if p.returncode != 0:
                doc["results"][pid] = {"status": "error", "error": p.stderr[-500:], "times": times}
                break
            if dt > CAP:
                doc["results"][pid] = {"status": "timeout", "time": dt, "times": times,
                                       "error": "one run took %.1f s, over the %d s cap" % (dt, CAP)}
                break
            if len(times) >= 3 or times[0] > SLOW or sum(times) > CAP:
                doc["results"][pid] = {"status": "ok", "time": min(times), "times": times, "output": parse(p.stdout)}
                break
        r = doc["results"][pid]
        print("%-10s %-10s %s" % (pid, r["status"], ("%.4f s" % r["time"]) if "time" in r else r.get("error", "")[:100]))
        sys.stdout.flush()
        with open(outpath, "w") as fh:
            json.dump(doc, fh)


if __name__ == "__main__":
    main()
