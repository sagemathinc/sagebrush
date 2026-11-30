"""The Smith-form benchmark: time Sagebrush on every corpus case, certify each output with check.py,
and write a Markdown table next to Sage 10.10's timings from oracle.sage.

    python3 bench/smith/run.py --corpus DIR --oracle SAGE.json --out DIR \
        [--python PY] [--pythonpath NATIVE_PKG_PARENT] [--maxn N] [--timeout S]

Run it with an interpreter that has python-flint (the checker's dependency).  The child process runs
the native Sagebrush package with --python and --pythonpath.  Times are the minimum of 3 runs below
n = 100 and a single run from n = 100 on, as in oracle.sage.
"""

import argparse
import json
import math
import os
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from check import _strip, check  # noqa: E402
from gen import check_corpus  # noqa: E402


def _bits(m):
    return max((abs(x).bit_length() for row in m for x in row), default=0)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--corpus", required=True)
    ap.add_argument("--oracle", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--python", default=sys.executable)
    ap.add_argument("--pythonpath", default=None)
    ap.add_argument("--maxn", type=int, default=10**9)
    ap.add_argument("--timeout", type=float, default=3600)
    a = ap.parse_args()
    check_corpus(a.corpus)
    oracle = json.load(open(a.oracle))
    os.makedirs(os.path.join(a.out, "results"), exist_ok=True)
    env = dict(os.environ)
    if a.pythonpath:
        env["PYTHONPATH"] = a.pythonpath
    rows, bad = [], 0
    for name in sorted(os.listdir(a.corpus)):
        if not name.endswith(".json"):
            continue
        case = json.load(open(os.path.join(a.corpus, name)))
        n = max(case["rows"], case["cols"])
        if n > a.maxn:
            continue
        ref = oracle["cases"].get(case["id"])
        out = os.path.join(a.out, "results", name)
        reps = 1 if n >= 100 else 3
        try:
            subprocess.run(
                [
                    a.python,
                    os.path.join(HERE, "sagebrush_smith.py"),
                    os.path.join(a.corpus, name),
                    out,
                    str(reps),
                ],
                env=env,
                check=True,
                timeout=a.timeout,
                capture_output=True,
            )
        except subprocess.TimeoutExpired:
            rows.append((case, ref, None, "timeout", 0.0))
            bad += 1
            continue
        except subprocess.CalledProcessError as e:
            rows.append(
                (
                    case,
                    ref,
                    None,
                    "error: " + e.stderr.decode()[-200:].strip().splitlines()[-1],
                    0.0,
                )
            )
            bad += 1
            continue
        res = json.load(open(out))
        t = time.perf_counter()
        fails = check(case, res, ref and ref.get("elementary_divisors"))
        k = min(case["rows"], case["cols"])
        # (Sage's elementary_divisors() lists one per row for some tall
        # matrices: compared without the trailing zeros)
        if _strip(int(x) for x in res["elementary_divisors"]) != _strip(
            res["D"][i][i] for i in range(k)
        ):
            fails.append("elementary_divisors() != diagonal of D")
        tc = time.perf_counter() - t
        bad += bool(fails)
        rows.append((case, ref, res, "; ".join(fails) or "certified", tc))
        print(case["id"], rows[-1][3], flush=True)
    write_table(rows, oracle, os.path.join(a.out, "table.md"))
    return 1 if bad else 0


def _ratio(ours, sage):
    return ours / sage if ours is not None and sage else None


def _f(x, fmt="%.3f"):
    return "—" if x is None else fmt % x


def _geomean(v):
    return math.exp(sum(map(math.log, v)) / len(v)) if v else None


def write_table(rows, oracle, path):
    lines = [
        "Sage: %s.  Times in seconds; ratio = Sagebrush / Sage (below 1 is faster)."
        % oracle.get("sage", "?"),
        "",
        "| case | Sagebrush smith_form | Sage | ratio | Sagebrush elementary_divisors | Sage | ratio | U, V bits (ours) | U, V bits (Sage) | check | check s |",
        "|---|---:|---:|---:|---:|---:|---:|---|---|---|---:|",
    ]
    fam = {}
    for case, ref, res, verdict, tc in rows:
        ts = res and res["smith_form_s"]
        te = res and res["elementary_divisors_s"]
        capped = bool(ref and "over_cap_s" in ref)
        if capped or not ref:
            ref = None
        rs = _ratio(ts, ref and ref["smith_form_s"])
        re_ = _ratio(te, ref and ref["elementary_divisors_s"])
        if rs:
            fam.setdefault(case["family"], []).append((rs, re_))
        lines.append(
            "| %s | %s | %s | %s | %s | %s | %s | %s | %s | %s | %.2f |"
            % (
                case["id"],
                _f(ts),
                "over cap" if capped else _f(ref and ref["smith_form_s"]),
                _f(rs, "%.2fx"),
                _f(te),
                "over cap" if capped else _f(ref and ref["elementary_divisors_s"]),
                _f(re_, "%.2fx"),
                "%d, %d" % (_bits(res["U"]), _bits(res["V"])) if res else "—",
                "%d, %d" % (ref["U_maxbits"], ref["V_maxbits"]) if ref else "—",
                verdict,
                tc,
            )
        )
    lines += [
        "",
        "| family | geometric mean smith_form ratio | worst | geometric mean elementary_divisors ratio | worst |",
        "|---|---:|---:|---:|---:|",
    ]
    for f in sorted(fam):
        s = [x for x, _ in fam[f]]
        e = [y for _, y in fam[f] if y]
        lines.append(
            "| %s | %s | %s | %s | %s |"
            % (
                f,
                _f(_geomean(s), "%.2fx"),
                _f(max(s), "%.2fx"),
                _f(_geomean(e), "%.2fx"),
                _f(max(e) if e else None, "%.2fx"),
            )
        )
    with open(path, "w") as fh:
        fh.write("\n".join(lines) + "\n")


if __name__ == "__main__":
    sys.exit(main())
