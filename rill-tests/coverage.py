"""Coverage tiers for Rill corpus files that are not (yet) in SCOPE.json (design/rill.md section 15).

    python3 rill-tests/coverage.py rill-tests/first-hour/test_1.R [...]   # one line per file and a total
    python3 rill-tests/coverage.py --cases FILE                           # also each case's tier

Three tiers per case, each implying the one before:
  parses  Rill's parser accepts the whole case;
  runs    it then runs to R's exit status without a refusal ("doesn't support" / "not implemented") or host error;
  exact   stdout, stderr and the exit status equal R's recorded output (Rscript's last "Execution halted" dropped).
Run with plain Python, a case that needs a compiled engine module (linear algebra's _nplinalg, for example) is
reported as "engine" and counted only as parsing; the CLI build runs those.
Every Rill PR body quotes the first-hour line, as "first hour: parses P / runs R / exact E of N".
"""

import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), "lib"))

import _rill  # noqa: E402
from _rill import parse as _parse  # noqa: E402

REFUSALS = ("doesn't support", "not implemented in Sagebrush")


def cases(path):
    out, cur, buf = [], None, []
    with open(path, encoding="utf-8") as f:
        for line in f.read().split("\n"):
            if line.startswith("#-- "):
                if cur is not None:
                    out.append([cur, "\n".join(buf)])
                cur, buf = line[4:].split()[0], []
            else:
                buf.append(line)
    if cur is not None:
        out.append([cur, "\n".join(buf)])
    return out


def parses(src):
    try:
        _parse.parse(src)
        return True
    except Exception:
        return False


def tier(src, want):
    if not parses(src):
        return "none"
    try:
        got = _rill.run_cases([["case", src]])[0]
    except ModuleNotFoundError:
        return "engine"
    except Exception:
        return "parses"
    if any(r in got["stderr"] for r in REFUSALS) or got["status"] != want["status"]:
        return "parses"
    if (got["stdout"], got["stderr"], got["status"]) == (
            want["stdout"], want["stderr"].replace("Execution halted\n", ""), want["status"]):
        return "exact"
    return "runs"


def main(argv):
    show = "--cases" in argv
    files = [a for a in argv if not a.startswith("--")]
    total = {"parses": 0, "runs": 0, "exact": 0, "n": 0}
    for path in files:
        rec = {c["id"]: c for c in json.load(open(path[:-2] + ".out.json", encoding="utf-8"))["cases"]}
        t = {"parses": 0, "runs": 0, "exact": 0, "n": 0}
        for cid, src in cases(path):
            k = tier(src, rec[cid])
            t["n"] += 1
            t["engine"] = t.get("engine", 0) + (k == "engine")
            k = "parses" if k == "engine" else k
            for name in ("parses", "runs", "exact"):
                if ["none", "parses", "runs", "exact"].index(k) >= ["none", "parses", "runs", "exact"].index(name):
                    t[name] += 1
            if show:
                print("  %-36s %s" % (cid, k))
        print("%s: parses %d / runs %d / exact %d of %d%s" % (os.path.relpath(path), t["parses"], t["runs"], t["exact"], t["n"],
              " (%d need an engine module)" % t["engine"] if t.get("engine") else ""))
        for name in total:
            total[name] += t[name]
    if len(files) > 1:
        print("total: parses %d / runs %d / exact %d of %d" % (total["parses"], total["runs"], total["exact"], total["n"]))


if __name__ == "__main__":
    main(sys.argv[1:])
