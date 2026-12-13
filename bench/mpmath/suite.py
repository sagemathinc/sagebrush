"""mpmath 1.3.0's own test modules on one backend, in CI (design/mpmath-core.md 6.1, point 2).

    python3 bench/mpmath/suite.py --backend sagebrush --shard 1/2 [-j 4] [test_convert ...]

Runs the overlaid package's test modules (packages/pypi-mpmath) under pyjs,
with SAGEBRUSH_MPMATH_BACKEND set to the backend, one process per module
(run_tests.py), and fails if any test fails, any module crashes or doesn't
import, or one runs past its timeout.  The modules are split into shards by
their measured seconds (WEIGHT, Nov 10, both backends' larger; 1 for the
rest), the heaviest first to the lightest shard, so each shard's set is the
same on every run.

KNOWN names the tests that fail on the reference too (CPython + NumPy +
mpmath, the versions CI pins), each with its reason and the errors it may
fail with here.  A known test still runs; its failure with one of those
errors is reported as "known", not counted; any other failure of it counts.
If it passes, is skipped or is gone, the run fails, so the entry can't go
stale.  Nothing else is skipped.
"""
import argparse, concurrent.futures as cf, json, os, shutil, subprocess, sys, tempfile, time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..", "..")
CLI = os.path.join(ROOT, "dist", "src", "cli.js")
WEIGHT = {"test_calculus": 150, "test_functions2": 100, "test_elliptic": 65, "test_quad": 20, "test_gammazeta": 12,
          "test_eigen_symmetric": 7, "test_levin": 6, "test_convert": 6, "test_compatibility": 5, "test_functions": 5}
# {module: {test: (reason, the errors it may fail with here: prefixes of run_tests.py's "error")}}
KNOWN = {
    "test_convert": {
        "test_compatibility": (
            "fails on the reference too: CPython 3.14.10 + NumPy 2.5.1 + mpmath 1.3.0 raise AssertionError at "
            "`assert diff < 2.0**-53` (test_convert.py line 226) for numpy.float16, as under NumPy 2's promotion "
            "(NEP 50) the Python float 2.0**-53 becomes float16 0.0 and 0.0 < 0.0 is False; mpmath 1.3.0's test "
            "predates NumPy 2 (np.core.numerictypes.typeDict: numpy.core is a deprecated alias of the private "
            "numpy._core there, and Sagebrush's numpy has no numpy.core)",
            ("AttributeError: module 'numpy' has no attribute 'core'", "AssertionError")),
    },
}


def classify(mod, r):
    """(ok, known, problems) for one module's run_tests.py result r: known lists the known
    tests that failed as expected (dropped from r's failures and count), problems the
    known tests that didn't."""
    known, problems = [], []
    if {"crash", "timeout", "import_error"} & set(r):
        return False, known, problems
    rest = []
    for f in r.get("failures", []):
        k = KNOWN.get(mod, {}).get(f["test"])
        if k and f["error"].startswith(k[1]):
            known.append(f["test"])
        else:
            rest.append(f)
    r["failures"], r["failed"] = rest, r.get("failed", 1) - len(known)
    for t in sorted(KNOWN.get(mod, {})):
        if t in known or any(f["test"] == t for f in rest):
            continue
        problems.append("%s.%s is in KNOWN but %s: remove it from the list" % (mod, t, "passed" if t in r.get("passed_tests", ()) else "didn't fail (skipped or gone)"))
    return r["failed"] == 0 and not problems, known, problems


ap = argparse.ArgumentParser()
ap.add_argument("--backend", choices=("sagebrush", "python"), required=True)
ap.add_argument("--shard", default="1/1")
ap.add_argument("-j", type=int, default=max(1, (os.cpu_count() or 2) // 2))
ap.add_argument("--timeout", type=int, default=480)
ap.add_argument("modules", nargs="*", help="only these of the shard's modules (a local run)")
args = ap.parse_args()
k, n = map(int, args.shard.split("/"))

work = tempfile.mkdtemp(prefix="mpmath-suite-")
shutil.copytree(os.path.join(ROOT, "packages", "pypi-mpmath", "py", "mpmath"), os.path.join(work, "mpmath"), ignore=shutil.ignore_patterns("__pycache__"))
for f in ("pytest.py", "run_tests.py"):
    shutil.copy(os.path.join(HERE, f), work)
mods = sorted(f[:-3] for f in os.listdir(os.path.join(work, "mpmath", "tests")) if f.startswith("test_") and f.endswith(".py"))
load, shards = [0] * n, [[] for _ in range(n)]
for m in sorted(mods, key=lambda m: (-WEIGHT.get(m, 1), m)):
    i = load.index(min(load))
    load[i] += WEIGHT.get(m, 1)
    shards[i].append(m)
mine = sorted(m for m in shards[k - 1] if not args.modules or m in args.modules)


def run(mod):
    t = time.time()
    env = {**os.environ, "PYTHONDONTWRITEBYTECODE": "1", "SAGEBRUSH_MPMATH_BACKEND": args.backend}
    try:
        p = subprocess.run(["node", CLI, "run_tests.py", mod], cwd=work, capture_output=True, text=True, timeout=args.timeout, env=env)
        line = (p.stdout.strip().splitlines() or ["{}"])[-1]
        try:
            r = json.loads(line)
        except ValueError:
            r = {"crash": (p.stdout + p.stderr)[-1500:]}
    except subprocess.TimeoutExpired:
        r = {"timeout": args.timeout}
    r["wall"] = round(time.time() - t, 1)
    return mod, r


bad = 0
with cf.ThreadPoolExecutor(args.j) as ex:
    for mod, r in ex.map(run, mine):
        ok, known, problems = classify(mod, r)
        bad += not ok
        print("%-6s %-26s %4s passed %5.1f s%s" % ("ok" if ok else "FAIL", mod, r.get("passed", "-"), r["wall"],
                                                  "".join(", known failure: " + t for t in known)), flush=True)
        for t in known:
            print("       (%s.%s, known: %s)" % (mod, t, KNOWN[mod][t][0]))
        for p in problems:
            print("       " + p)
        if not ok and (r.get("failures") or not problems):
            print(json.dumps({x: r[x] for x in ("failures", "crash", "timeout", "import_error") if x in r}, indent=1)[:4000])
shutil.rmtree(work, ignore_errors=True)
print("backend %s, shard %d/%d: %d modules, %d failed" % (args.backend, k, n, len(mine), bad))
sys.exit(1 if bad else 0)
