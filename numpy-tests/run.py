"""Check sagebrush's numpy against NumPy itself.

    python3 numpy-tests/run.py            # every numpy-tests/test_*.py
    python3 numpy-tests/run.py linalg -v  # those whose name contains "linalg", with diffs
    python3 numpy-tests/run.py test_fft.py  # that program only (a NAME that is a program's file name selects only it)
    python3 numpy-tests/run.py --dir D    # the test_*.py programs of directory D instead
    python3 numpy-tests/run.py --results FILE  # also record each program's pass/fail as JSON

Each program runs under CPython with the real NumPy and under sagebrush; both
must exit with status 0, and their stdout must be identical.  Programs print results rather
than assert, so a difference shows exactly what differs.
"""
import difflib, json, os, subprocess, sys, concurrent.futures as cf

HERE = os.path.dirname(os.path.abspath(__file__))
CLI = os.path.join(os.path.dirname(HERE), "dist", "src", "cli.js")
argv = sys.argv[1:]
results_file = None
if "--results" in argv:
    i = argv.index("--results")
    if i + 1 == len(argv) or argv[i + 1].startswith("-"):
        sys.exit("--results needs a file")
    results_file = argv[i + 1]
    del argv[i:i + 2]
if "--dir" in argv:
    i = argv.index("--dir")
    if i + 1 == len(argv):
        sys.exit("usage: run.py [--dir D] [-v] [NAME ...]: --dir needs a directory")
    HERE = os.path.abspath(argv[i + 1])
    del argv[i:i + 2]
args = [a for a in argv if not a.startswith("-")]
verbose = "-v" in sys.argv
programs = [f for f in os.listdir(HERE) if f.startswith("test_") and f.endswith(".py")]
files = sorted(f for f in programs if not args or any(a == f if a in programs else a in f for a in args))
workers = min(8, max(1, int(os.environ.get("SAGEBRUSH_CPUS", "8"))))


# The reference NumPy runs on its X86_V3 (AVX2) loops on every machine NumPy dispatches to X86_V3, as in CI: its AVX-512 loops sum in
# another order (last-bit differences, signed zeros) and drop elements in power/arctan2 reductions (numpy#33528).
ORACLE_ENV = dict(os.environ)
ORACLE_ENV.setdefault("NPY_DISABLE_CPU_FEATURES", "X86_V4 AVX512_ICL AVX512_SPR")
# OpenBLAS picks its kernels by CPU too (SkylakeX/Zen kernels on AVX-512 hosts), and its dot/gemv/gemm sum in another order
# there: float64 products near 1e16 differ in the last digit between an AVX2 and an AVX-512 runner. Haswell's kernels, as in
# the conformance harnesses, give every x86-64 host the AVX2 runners' results.
ORACLE_ENV.setdefault("OPENBLAS_CORETYPE", "Haswell")


def run(cmd, env=None):
    p = subprocess.run(cmd, cwd=HERE, env=env, capture_output=True, timeout=120)
    return p.returncode, p.stdout.decode(errors="replace"), p.stderr.decode(errors="replace")


def one(f):
    return f, run([sys.executable, f], ORACLE_ENV), run(["node", CLI, f])


results = {}
bad = 0
with cf.ThreadPoolExecutor(workers) as ex:
    for f, ref, got in ex.map(one, files):
        # (a program that fails on both sides, a missing fixture say, is a failure, not an agreement: both must exit 0)
        ok = ref[0] == 0 and got[0] == 0 and ref[1] == got[1]
        results[f] = ok
        print("%-28s %s  (%d lines)" % (f, "ok" if ok else "DIFF", ref[1].count("\n")))
        if not ok:
            bad += 1
            if verbose or len(files) == 1:
                if ref[0] != 0 or got[0] != 0:
                    print("  exit status: numpy %s, sagebrush %s (both must be 0)" % (ref[0], got[0]))
                    print("  " + (got[2] if got[0] != 0 else ref[2]).strip().replace("\n", "\n  ")[-1500:])
                for line in list(difflib.unified_diff(ref[1].splitlines(), got[1].splitlines(), "numpy", "sagebrush", lineterm="", n=0))[:80]:
                    print("  " + line[:300])
print("%d/%d identical" % (len(files) - bad, len(files)))
if results_file is not None:
    with open(results_file, "w", encoding="utf-8") as out:
        json.dump(results, out)
sys.exit(1 if bad else 0)
