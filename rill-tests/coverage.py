"""Coverage tiers for Rill corpus files that are not (yet) in SCOPE.json (design/rill.md section 15).

    python3 rill-tests/coverage.py rill-tests/first-hour/test_1.R [...]   # one line per file and a total
    python3 rill-tests/coverage.py --cases FILE                           # also each case's tier

Three tiers per case, each implying the one before:
  parses  Rill's parser accepts the whole case;
  runs    it then runs to R's exit status without a Rill refusal ("Sagebrush's R doesn't support ... yet" or
          "(R has it: not implemented in Sagebrush yet)") or a host error;
  exact   stdout, stderr and the exit status equal R's recorded output, with only Rscript's final "Execution halted"
          line dropped (the corpus replay's one normalization).
Cases are read with run.py's own reader. Run with plain Python, a case that needs a compiled engine module (linear
algebra's _nplinalg, for example) is reported as "engine" and counted only as parsing; the CLI build runs those.
Rill must run under this Python: a smoke case is checked first, and any other host error exits 1 rather than
being counted as a tier. Every Rill PR body quotes the first-hour line, "first hour: parses P / runs R / exact E of N".
"""

import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.append(os.path.join(os.path.dirname(HERE), "lib"))


def _load_reader():
    import importlib.util
    spec = importlib.util.spec_from_file_location("_rill_corpus_run", os.path.join(HERE, "run.py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.parse_cases


parse_cases = _load_reader()

try:
    import _rill  # noqa: E402
    from _rill import parse as _parse  # noqa: E402
except Exception as e:  # (an older Python can fail to import Rill at all)
    raise SystemExit("coverage.py: Rill does not import under Python %s: %s" % (sys.version.split()[0], e))

REFUSAL = re.compile(r"^Error: Sagebrush's R doesn't support .* yet$|\(R has it: not implemented in Sagebrush yet\)$",
                     re.M)
TIERS = ["none", "parses", "runs", "exact"]


def recorded(want):
    return want["stdout"], re.sub(r"Execution halted\n$", "", want["stderr"]), want["status"]


def tier(src, want):
    try:
        _parse.parse(src)
    except Exception:
        return "none"
    try:
        got = _rill.run_cases([["case", src]])[0]
    except ModuleNotFoundError:
        return "engine"
    if REFUSAL.search(got["stderr"]) or got["status"] != want["status"]:
        return "parses"
    return "exact" if (got["stdout"], got["stderr"], got["status"]) == recorded(want) else "runs"


def smoke():
    got = _rill.run_cases([["smoke", "1 + 1\n"]])[0]
    if got["stdout"] != "[1] 2\n" or got["status"] != 0:
        raise SystemExit("coverage.py: Rill does not run under Python %s (1 + 1 gave %r)"
                         % (sys.version.split()[0], got))


def main(argv):
    show = "--cases" in argv
    files = [a for a in argv if not a.startswith("--")]
    if not files:
        raise SystemExit(__doc__)
    smoke()
    total = {"parses": 0, "runs": 0, "exact": 0, "n": 0}
    for path in files:
        rec = {c["id"]: c for c in json.load(open(path[:-2] + ".out.json", encoding="utf-8"))["cases"]}
        t = {"parses": 0, "runs": 0, "exact": 0, "n": 0, "engine": 0}
        for cid, src in parse_cases(path):
            k = tier(src, rec[cid])
            t["n"] += 1
            if k == "engine":
                t["engine"] += 1
                k = "parses"
            for name in ("parses", "runs", "exact"):
                if TIERS.index(k) >= TIERS.index(name):
                    t[name] += 1
            if show:
                print("  %-36s %s" % (cid, k))
        print("%s: parses %d / runs %d / exact %d of %d%s" % (
            os.path.relpath(path), t["parses"], t["runs"], t["exact"], t["n"],
            " (%d need an engine module)" % t["engine"] if t["engine"] else ""))
        for name in total:
            total[name] += t[name]
    if len(files) > 1:
        print("total: parses %d / runs %d / exact %d of %d" % (total["parses"], total["runs"], total["exact"], total["n"]))


if __name__ == "__main__":
    main(sys.argv[1:])
