"""M1b phase 2's before-and-after measurements (design/integer.md section 6).

    python3 bench/integer/compare.py --base BASE_CLI --new NEW_CLI [--rounds 7] [--only SUITES] [--out DIR]

BASE_CLI and NEW_CLI are two sagebrush CLIs (build/cli/pyjs of each tree).  Each
round runs every suite under both, in alternating order (base first in even
rounds, new first in odd ones), one process per suite and build, so a slow
spell of the machine falls on both.  Suites:

  loops     bench/integer/loops.py in Sage mode: Integer column (new) against int (base): gate (a)
            (both builds run with SAGEBRUSH_SAGE_INTEGER=--literals, by default 1: NEW's Sage-mode literals
            are Integers, as after the Sage layer's M1b-1 turns them on)
  plain     bench/integer/plain_int.py in Python mode and in Sage mode: gate (b), plain ints
  parents   bench/integer/parents.sage: other parents with Integers, both directions; results compared
  bench     bench/bench.py in Python mode: gate (b)
  pyperf    bench/pyperformance/bm_*.py in Python mode: gate (b)

The tables give each row's median over the rounds (each round's value itself
the median of the in-process runs), the ratio new/base, and the spread
(max-min)/median of each column, so a bimodal row shows as such.  The raw
lines are kept in OUT/raw.tsv.
"""

import argparse, collections, math, os, statistics as st, subprocess, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))

ap = argparse.ArgumentParser()
ap.add_argument("--base", required=True)
ap.add_argument("--new", required=True)
ap.add_argument("--rounds", type=int, default=7)
ap.add_argument("--only", default="loops,plain,parents,bench,pyperf")
ap.add_argument("--out", default="/tmp/m1b-compare")
ap.add_argument("--pyperf", default="", help="comma list of bm_ names (default all)")
ap.add_argument("--literals", default="1", help="SAGEBRUSH_SAGE_INTEGER for both builds (1: Sage mode's literals are Integers in NEW)")
a = ap.parse_args()
os.makedirs(a.out, exist_ok=True)
suites = a.only.split(",")
PYPERF = sorted(f for f in os.listdir(os.path.join(ROOT, "bench/pyperformance")) if f.startswith("bm_") and f.endswith(".py"))
if a.pyperf:
    PYPERF = [f for f in PYPERF if f[3:-3] in a.pyperf.split(",")]


def jobs(build):
    """(suite, key prefix, argv) for one build: the commands of one round."""
    cli = a.base if build == "base" else a.new
    out = []
    if "loops" in suites:
        out.append(("loops", "", [cli, "--sage", os.path.join(HERE, "loops.py"), "int" if build == "base" else "Integer"]))
    if "plain" in suites:
        out.append(("plain", "", [cli, os.path.join(HERE, "plain_int.py"), "python"]))
        out.append(("plain", "", [cli, "--sage", os.path.join(HERE, "plain_int.py"), "sage"]))
    if "parents" in suites:
        out.append(("parents", "", [cli, "--sage", os.path.join(HERE, "parents.sage")]))
    if "bench" in suites:
        out.append(("bench", "", [cli, os.path.join(ROOT, "bench/bench.py")]))
    if "pyperf" in suites:
        for f in PYPERF:
            out.append(("pyperf", f[3:-3], [cli, os.path.join(ROOT, "bench/pyperformance", f)]))
    return out


vals = collections.defaultdict(list)  # (suite, row, build) -> [value per round]
results = collections.defaultdict(set)  # (row, build) -> results seen (parents' hashes, loops' digits)
raw = open(os.path.join(a.out, "raw.tsv"), "w")


def parse(suite, tag, build, text):
    for line in text.splitlines():
        p = line.split("\t")
        if suite == "loops" and len(p) == 5 and p[0] == "loops":
            vals[("loops", p[2], build)].append(float(p[3]))
            results[(p[2], build)].add(p[4].split(" ")[0])
        elif suite == "plain" and len(p) == 5 and p[0] == "plain":
            vals[("plain", p[1] + ": " + p[2], build)].append(float(p[3]))
            results[(p[1] + ": " + p[2], build)].add(p[4])
        elif suite == "parents" and len(p) == 5 and p[0] == "parents":
            vals[("parents", p[1], build)].append(float(p[2]))
            results[(p[1], build)].add(p[3])
        elif suite == "bench":
            f = line.split()
            if len(f) >= 3 and not line.startswith(" "):
                try:
                    vals[("bench", f[0], build)].append(float(f[2]))
                except ValueError:
                    pass
        elif suite == "pyperf":
            f = line.split()
            if len(f) == 3:
                try:
                    vals[("pyperf", f[0], build)].append(float(f[2]))
                except ValueError:
                    pass


t0 = time.time()
for r in range(a.rounds):
    order = ["base", "new"] if r % 2 == 0 else ["new", "base"]
    # (suite by suite, both builds back to back, so the pair sees the same machine)
    pairs = list(zip(jobs(order[0]), jobs(order[1])))
    for pair in pairs:
        for build, (suite, tag, argv) in zip(order, pair):
            env = dict(os.environ, SAGEBRUSH_SAGE_INTEGER=a.literals)
            p = subprocess.run(argv, capture_output=True, text=True, timeout=3600, cwd=ROOT, env=env)
            if p.returncode:
                print("FAILED %s %s: %s" % (build, " ".join(argv[1:]), p.stderr[-800:]), file=sys.stderr)
            for line in p.stdout.splitlines():
                raw.write("%d\t%s\t%s\t%s\n" % (r, build, suite, line))
            parse(suite, tag, build, p.stdout)
    raw.flush()
    print("round %d done, %.0f s" % (r + 1, time.time() - t0), file=sys.stderr)


def spread(v):
    return 100 * (max(v) - min(v)) / st.median(v) if v else float("nan")


for suite, unit in [("loops", "s"), ("plain", "s"), ("parents", "us/iter"), ("bench", "ms"), ("pyperf", "ms")]:
    if suite not in suites:
        continue
    rows = []
    for (s, row, build) in vals:
        if s == suite and build == "base" and row not in rows:
            rows.append(row)
    if not rows:
        continue
    print("\n### %s (%s; median of %d interleaved rounds)\n" % (suite, unit, a.rounds))
    same = suite in ("loops", "plain", "parents")
    print("| row | base | new | new/base | spread base | spread new |%s" % (" results |" if same else ""))
    print("|---|---|---|---|---|---|%s" % ("---|" if same else ""))
    logs = []
    for row in rows:
        b, n = vals[(suite, row, "base")], vals[(suite, row, "new")]
        if not b or not n:
            continue
        mb, mn = st.median(b), st.median(n)
        logs.append(math.log(mn / mb))
        res = ""
        if same:
            rb, rn = results[(row, "base")], results[(row, "new")]
            res = " identical |" if rb == rn and len(rb) == 1 else " DIFFER %s / %s |" % (sorted(rb), sorted(rn))
        print("| %s | %.4g | %.4g | x%.3f | %.1f%% | %.1f%% |%s" % (row, mb, mn, mn / mb, spread(b), spread(n), res))
    if logs and suite != "loops":
        print("\ngeomean new/base: x%.4f" % math.exp(sum(logs) / len(logs)))
