#!/usr/bin/env python3
"""fplll's command-line tool (Ubuntu's fplll-tools) on the LLL problems, as a reference.

    python3 drivers/fplll.py INPUTS_DIR OUT_JSON ID [ID ...]

Runs `fplll -a lll -d 0.99 -e 0.51` (fplll's default eta) on the basis. The time
is the whole process (start, reading and printing the matrix included), as
fplll offers no in-process timing from the command line; for these sizes
start-up is a few milliseconds. Same timing rule as the other drivers,
including BENCH_CAP (seconds, default 300).
"""
import json
import os
import subprocess
import sys
import time

CAP, SLOW = float(os.environ.get("BENCH_CAP", "300")), 10.0
FPLLL = os.environ.get("FPLLL", "fplll")


def main():
    indir, outpath, ids = sys.argv[1], sys.argv[2], sys.argv[3:]
    try:
        ver = subprocess.run([FPLLL, "--version"], capture_output=True, text=True).stdout.strip().splitlines()[0]
    except Exception:  # noqa: BLE001
        ver = "fplll"
    doc = {"system": "fplll", "version": ver, "results": {}}
    for pid in ids:
        inp = json.load(open(os.path.join(indir, pid + ".json")))
        if "delta" not in inp:
            doc["results"][pid] = {"status": "not supported", "error": "fplll is only run on the LLL problems"}
            continue
        num, den = inp["delta"].split("/")
        delta = "%.17g" % (int(num) / int(den))
        text = "[" + "\n".join("[" + " ".join(row) + "]" for row in inp["m"]) + "]\n"
        times, out = [], None
        while True:
            t0 = time.perf_counter()
            p = subprocess.run([FPLLL, "-a", "lll", "-d", delta, "-e", "0.51"], input=text, capture_output=True, text=True)
            dt = time.perf_counter() - t0
            times.append(dt)
            if p.returncode != 0:
                doc["results"][pid] = {"status": "error", "error": p.stderr[-500:], "times": times}
                break
            out = p.stdout
            if dt > CAP:
                doc["results"][pid] = {"status": "timeout", "time": dt, "times": times,
                                       "error": "one run took %.1f s, over the %d s cap" % (dt, CAP)}
                break
            if len(times) >= 3 or times[0] > SLOW or sum(times) > CAP:
                rows = [line.strip().strip("[]").split() for line in out.strip().splitlines()]
                rows = [r for r in rows if r]
                doc["results"][pid] = {"status": "ok", "time": min(times), "times": times, "output": rows}
                break
        with open(outpath, "w") as fh:
            json.dump(doc, fh)


if __name__ == "__main__":
    main()
