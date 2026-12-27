"""Run a domain of independent checks (gen/strings.cjs) on CPython and on Sagebrush, and print each kind of difference once.

    python3 lines.py --domain strings --seeds 1-200 --ref "python3 -I" --impl "node dist/src/cli.js" [--skip REGEX]

Each line `P(...)` of a program prints one line, so the differing lines are the differing checks, already minimal. They
are grouped by the check with its literals abstracted and by the two outcomes' types. --skip leaves out the differences
whose Sagebrush output matches (a gap already known).
"""
import argparse
import os
import re
import shlex
import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))


def shape(check, ref, out):
    a = re.sub(r"'(\\.|[^'\\])*'|\"(\\.|[^\"\\])*\"", "S", check)
    kind = lambda line: re.sub(r"'[^']*'", "S", line.split(":")[0])
    return re.sub(r"\d+", "N", a), kind(ref), kind(out)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--domain", default="strings")
    ap.add_argument("--seeds", required=True, help="A-B")
    ap.add_argument("--ref", default="python3 -I")
    ap.add_argument("--impl", required=True)
    ap.add_argument("--skip")
    ap.add_argument("--jobs", type=int, default=os.cpu_count())
    ap.add_argument("--show", type=int, default=60)
    a = ap.parse_args()
    lo, hi = map(int, a.seeds.split("-"))
    gen = os.path.join(HERE, "gen", a.domain + ".cjs")

    def one(seed):
        src = subprocess.run(["node", gen, str(seed)], capture_output=True, text=True, check=True).stdout
        with tempfile.NamedTemporaryFile("w", suffix=".py") as f:
            f.write(src)
            f.flush()
            ref, out = (subprocess.run([*shlex.split(c), f.name], capture_output=True, text=True, timeout=120) for c in (a.ref, a.impl))
        checks = [x for x in src.split("\n") if x.startswith("P(")]
        r, x = ref.stdout.split("\n")[:-1], out.stdout.split("\n")[:-1]
        if len(r) != len(checks):
            raise SystemExit(f"seed {seed}: the reference printed {len(r)} lines for {len(checks)} checks: {ref.stderr[-300:]}")
        x += [f"(no output: {out.stderr[-200:]!r})"] * (len(checks) - len(x))
        return seed, list(zip(checks, r, x))

    total, groups = 0, {}
    with ThreadPoolExecutor(a.jobs) as pool:
        for seed, rows in pool.map(one, range(lo, hi + 1)):
            total += len(rows)
            for check, r, x in rows:
                if r != x and not (a.skip and re.search(a.skip, x)):
                    groups.setdefault(shape(check, r, x), []).append((seed, check, r, x))
    print(f"{total} checks, {sum(map(len, groups.values()))} differ, {len(groups)} kinds")
    for rows in sorted(groups.values(), key=len, reverse=True)[: a.show]:
        seed, check, r, x = rows[0]
        print(f"{len(rows)}x seed {seed}: {check}\n    CPython   {r[:200]}\n    Sagebrush {x[:200]}")
    raise SystemExit(1 if groups else 0)


main()
